param location string = resourceGroup().location
param registryName string = 'belle${uniqueString(resourceGroup().id)}'

resource registry 'Microsoft.ContainerRegistry/registries@2025-11-01' = {
  name: registryName
  location: location
  sku: { name: 'Basic' }
  properties: {
    adminUserEnabled: false
    roleAssignmentMode: 'LegacyRegistryPermissions'
    policies: { azureADAuthenticationAsArmPolicy: { status: 'enabled' } }
  }
}

resource deployIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'belle-combined-github'
  location: location
}

resource githubMain 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = {
  parent: deployIdentity
  name: 'github-main'
  properties: {
    issuer: 'https://token.actions.githubusercontent.com'
    subject: 'repo:Abe27342/belle-puzzles:ref:refs/heads/main'
    audiences: [ 'api://AzureADTokenExchange' ]
  }
}

resource pullIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'belle-combined-pull'
  location: location
}

var acrPush = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '8311e382-0749-4cb8-b61a-304f252e45ec')
var acrPull = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
var reader = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'acdd72a7-3385-48ef-bd42-f606fba81ae7')

// Reader lets the workflow discover this registry's login server through ARM.
resource publishRoles 'Microsoft.Authorization/roleAssignments@2022-04-01' = [for role in [acrPush, reader]: {
  scope: registry
  name: guid(registry.id, deployIdentity.id, role)
  properties: {
    principalType: 'ServicePrincipal'
    principalId: deployIdentity.properties.principalId
    roleDefinitionId: role
  }
}]

resource pullRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: registry
  name: guid(registry.id, pullIdentity.id, acrPull)
  properties: {
    principalType: 'ServicePrincipal'
    principalId: pullIdentity.properties.principalId
    roleDefinitionId: acrPull
  }
}

output registryName string = registry.name
output githubClientId string = deployIdentity.properties.clientId
output tenantId string = tenant().tenantId
output subscriptionId string = subscription().subscriptionId
