param location string = resourceGroup().location
param registryName string = 'belle${uniqueString(resourceGroup().id)}'
@description('Web App name and prefix for its resources. Leave room for the -postgres-pe suffix.')
@minLength(2)
@maxLength(52)
param webAppName string = 'combined-puzzlehunt-service'
@description('Log Analytics workspace for container console logs, in the same resource group and region as the Web App.')
param logWorkspaceName string = 'belle-puzzles-logs'
@description('Existing PostgreSQL Flexible Server in this resource group, configured for public access.')
param postgresServerName string
@description('Full commit SHA already published by the combined image workflow.')
@minLength(40)
@maxLength(40)
param imageTag string
param discordClientId string
@description('Comma-separated guild IDs routed to this bot. Pass an empty string to handle all its guilds.')
param guildIds string
@description('Exact browser origins, comma-separated. Omit until the website is ready.')
param allowedOrigins string = ''
@description('Existing Key Vault readable by the Web App managed identity.')
param keyVaultName string
param databaseUrlSecretName string = 'database-url'
param discordTokenSecretName string = 'discord-token'
param serviceTokenSecretName string = 'puzzlehunt-service-token'
param googleApiKeySecretName string = 'google-api-key'

func vaultRef(vault string, secretName string) string => '@Microsoft.KeyVault(VaultName=${vault};SecretName=${secretName})'

resource registry 'Microsoft.ContainerRegistry/registries@2025-11-01' existing = { name: registryName }
resource pullIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = { name: 'belle-combined-pull' }
resource deployIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = { name: 'belle-combined-github' }
resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2025-08-01' existing = { name: postgresServerName }

resource network 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: '${webAppName}-vnet'
  location: location
  properties: {
    addressSpace: { addressPrefixes: [ '10.42.0.0/24' ] }
    subnets: [
      {
        name: 'web'
        properties: {
          addressPrefix: '10.42.0.0/26'
          delegations: [
            {
              name: 'app-service'
              properties: { serviceName: 'Microsoft.Web/serverFarms' }
            }
          ]
        }
      }
      {
        name: 'endpoints'
        properties: {
          addressPrefix: '10.42.0.64/27'
          privateEndpointNetworkPolicies: 'Disabled'
        }
      }
    ]
  }
}

resource webSubnet 'Microsoft.Network/virtualNetworks/subnets@2024-05-01' existing = {
  parent: network
  name: 'web'
}
resource endpointSubnet 'Microsoft.Network/virtualNetworks/subnets@2024-05-01' existing = {
  parent: network
  name: 'endpoints'
}

resource postgresDns 'Microsoft.Network/privateDnsZones@2024-06-01' = {
  name: 'privatelink.postgres.database.azure.com'
  location: 'global'
}
resource dnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = {
  parent: postgresDns
  name: '${webAppName}-vnet'
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: { id: network.id }
  }
}
resource endpoint 'Microsoft.Network/privateEndpoints@2024-05-01' = {
  name: '${webAppName}-postgres-pe'
  location: location
  properties: {
    subnet: { id: endpointSubnet.id }
    privateLinkServiceConnections: [
      {
        name: 'postgres'
        properties: {
          privateLinkServiceId: postgres.id
          groupIds: [ 'postgresqlServer' ]
        }
      }
    ]
  }
}
resource dnsGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = {
  parent: endpoint
  name: 'default'
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'postgres'
        properties: { privateDnsZoneId: postgresDns.id }
      }
    ]
  }
}

resource plan 'Microsoft.Web/serverfarms@2024-04-01' = {
  name: '${webAppName}-plan'
  location: location
  kind: 'linux'
  sku: { name: 'B1', tier: 'Basic', capacity: 1 }
  properties: { reserved: true }
}
resource app 'Microsoft.Web/sites@2024-04-01' = {
  name: webAppName
  location: location
  kind: 'app,linux,container'
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${pullIdentity.id}': {} }
  }
  properties: {
    serverFarmId: plan.id
    keyVaultReferenceIdentity: pullIdentity.id
    virtualNetworkSubnetId: webSubnet.id
    httpsOnly: true
    publicNetworkAccess: 'Enabled'
    siteConfig: {
      alwaysOn: true
      ftpsState: 'Disabled'
      http20Enabled: true
      minTlsVersion: '1.2'
      healthCheckPath: '/liveness'
      linuxFxVersion: 'DOCKER|${registry.properties.loginServer}/belle-combined:${imageTag}'
      acrUseManagedIdentityCreds: true
      acrUserManagedIdentityID: pullIdentity.properties.clientId
      appSettings: [
        { name: 'WEBSITES_PORT', value: '3000' }
        { name: 'PORT', value: '3000' }
        { name: 'WEBSITE_WARMUP_PATH', value: '/liveness' }
        { name: 'WEBSITE_WARMUP_STATUSES', value: '200' }
        { name: 'WEBSITES_CONTAINER_STOP_TIME_LIMIT', value: '35' }
        { name: 'CLIENT_ID', value: discordClientId }
        { name: 'DISCORD_TOKEN', value: vaultRef(keyVaultName, discordTokenSecretName) }
        ...(empty(guildIds) ? [] : [{ name: 'GUILD_ALLOW_LIST', value: guildIds }])
        ...(empty(allowedOrigins) ? [] : [{ name: 'PUZZLEHUNT_ALLOWED_ORIGINS', value: allowedOrigins }])
        { name: 'PUZZLEHUNT_SERVICE_TOKEN', value: vaultRef(keyVaultName, serviceTokenSecretName) }
        { name: 'GOOGLE_API_KEY', value: vaultRef(keyVaultName, googleApiKeySecretName) }
        { name: 'DATABASE_URL', value: vaultRef(keyVaultName, databaseUrlSecretName) }
      ]
    }
  }
  dependsOn: [ dnsLink, dnsGroup ]
}

resource logWorkspace 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: logWorkspaceName
  location: location
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
  }
}

resource consoleLogs 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'container-console'
  scope: app
  properties: {
    workspaceId: logWorkspace.id
    logAnalyticsDestinationType: 'Dedicated'
    logs: [
      { category: 'AppServiceConsoleLogs', enabled: true }
    ]
  }
}

var websiteContributor = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'de139f84-1756-47ae-9be6-808fbbe84772')
resource deployRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: app
  name: guid(app.id, deployIdentity.id, websiteContributor)
  properties: {
    principalType: 'ServicePrincipal'
    principalId: deployIdentity.properties.principalId
    roleDefinitionId: websiteContributor
  }
}

output webAppName string = app.name
output url string = 'https://${app.properties.defaultHostName}'
