targetScope = 'resourceGroup'

@description('Region for the entire new stack. Pass this location to the Web App deployment too.')
param location string

param registryName string = 'belle${uniqueString(resourceGroup().id)}'
param prodVaultName string = 'kv-prod-${uniqueString(resourceGroup().id)}'
param stagingVaultName string = 'kv-staging-${uniqueString(resourceGroup().id)}'

@description('Globally unique PostgreSQL Flexible Server name.')
@minLength(3)
@maxLength(63)
param serverName string = 'belle-puzzles-db-${uniqueString(resourceGroup().id)}'

@description('Public IPv4 address of the workstation running psql, without a CIDR suffix.')
param clientIPv4 string

@secure()
param administratorLoginPassword string

module registry './combined-registry.bicep' = {
  params: {
    location: location
    registryName: registryName
  }
}

module vaults './combined-keyvaults.bicep' = {
  params: {
    location: location
    prodVaultName: prodVaultName
    stagingVaultName: stagingVaultName
  }
  // The vault module assigns a role to the runtime identity created by the registry module.
  dependsOn: [registry]
}

resource server 'Microsoft.DBforPostgreSQL/flexibleServers@2025-08-01' = {
  name: serverName
  location: location
  sku: {
    name: 'Standard_B1ms'
    tier: 'Burstable'
  }
  properties: {
    version: '18'
    administratorLogin: 'belle_admin'
    administratorLoginPassword: administratorLoginPassword
    network: {
      publicNetworkAccess: 'Enabled'
    }
    storage: {
      storageSizeGB: 32
      autoGrow: 'Disabled'
    }
    backup: {
      backupRetentionDays: 7
      geoRedundantBackup: 'Disabled'
    }
    highAvailability: {
      mode: 'Disabled'
    }
  }
}

var allowedIP = clientIPv4 == '0.0.0.0' ? fail('0.0.0.0 would allow all Azure services. Supply your public IPv4 address.') : clientIPv4

resource clientFirewallRule 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2025-08-01' = {
  parent: server
  name: 'test-client'
  properties: {
    startIpAddress: allowedIP
    endIpAddress: allowedIP
  }
}

@batchSize(1)
resource databases 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2025-08-01' = [for databaseName in ['belle_puzzles', 'belle_puzzles_staging']: {
  parent: server
  name: databaseName
  properties: {
    charset: 'UTF8'
  }
}]

output registryName string = registry.outputs.registryName
output githubClientId string = registry.outputs.githubClientId
output tenantId string = tenant().tenantId
output subscriptionId string = subscription().subscriptionId
output prodVaultName string = vaults.outputs.prodVaultName
output stagingVaultName string = vaults.outputs.stagingVaultName
output serverName string = server.name
output hostname string = server.properties.fullyQualifiedDomainName
