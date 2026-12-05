@description('Region for the Static Web App and its managed functions, independent of the combined host region.')
param location string = 'centralus'

param staticSiteName string = 'belle-puzzles-website'

resource deployIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  name: 'belle-combined-github'
}

resource site 'Microsoft.Web/staticSites@2024-04-01' = {
  name: staticSiteName
  location: location
  sku: {
    name: 'Free'
    tier: 'Free'
  }
  properties: {
    // A separate workflow will deploy the combined-host build using this site's token.
    provider: 'Custom'
    buildProperties: {
      skipGithubActionWorkflowGeneration: true
    }
  }
}

resource tokenReader 'Microsoft.Authorization/roleDefinitions@2022-04-01' = {
  name: guid(resourceGroup().id, 'swa-deployment-token-reader')
  properties: {
    roleName: 'SWA deployment token reader (${uniqueString(resourceGroup().id)})'
    description: 'Read the deployment token for an Azure Static Web App.'
    type: 'CustomRole'
    assignableScopes: [resourceGroup().id]
    permissions: [
      { actions: ['Microsoft.Web/staticSites/listsecrets/action'] }
    ]
  }
}

resource githubTokenReader 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: site
  name: guid(site.id, deployIdentity.id, tokenReader.id)
  properties: {
    principalType: 'ServicePrincipal'
    principalId: deployIdentity.properties.principalId
    roleDefinitionId: tokenReader.id
  }
}

output staticSiteName string = site.name
output siteOrigin string = 'https://${site.properties.defaultHostname}'
