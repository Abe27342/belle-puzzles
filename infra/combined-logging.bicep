@description('Existing combined Web App in this resource group.')
param webAppName string
@description('Region for the Log Analytics workspace.')
param location string
param logWorkspaceName string = 'belle-puzzles-logs'

resource app 'Microsoft.Web/sites@2024-04-01' existing = { name: webAppName }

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
