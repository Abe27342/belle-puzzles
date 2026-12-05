@description('Use the same Azure region as the new PostgreSQL server and Web App.')
param location string

@minLength(3)
@maxLength(24)
param prodVaultName string = 'kv-prod-${uniqueString(resourceGroup().id)}'

@minLength(3)
@maxLength(24)
param stagingVaultName string = 'kv-staging-${uniqueString(resourceGroup().id)}'

resource runtimeIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  name: 'belle-combined-pull'
}

var vaultNames = [prodVaultName, stagingVaultName]
resource vaults 'Microsoft.KeyVault/vaults@2024-11-01' = [for name in vaultNames: {
  name: name
  location: location
  properties: {
    tenantId: tenant().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    enablePurgeProtection: true
  }
}]

// The hosted app uses production; staging is accessed separately by developers.
var secretsUser = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6')
resource prodSecretsReader 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: vaults[0]
  name: guid(vaults[0].id, runtimeIdentity.id, secretsUser)
  properties: {
    principalType: 'ServicePrincipal'
    principalId: runtimeIdentity.properties.principalId
    roleDefinitionId: secretsUser
  }
}

output prodVaultName string = vaults[0].name
output stagingVaultName string = vaults[1].name
