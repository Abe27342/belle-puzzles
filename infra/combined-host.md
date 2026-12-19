# Deploy the combined bot and puzzlehunt service

This guide deploys the Discord bot and puzzlehunt API together on Azure App Service, starting with an Azure subscription. Create the [foundation](./combined-foundation.bicep) first, publish the container image, and initialize the databases and secrets. Then deploy the [Web App](./combined-webapp.bicep) and enable image updates from GitHub.

## Set the deployment context once

Run the commands from the repository root in PowerShell with Azure CLI, Bicep, and `psql` installed. You'll need:

-   An Azure subscription where you can create a resource group and register providers, and permission to create resources and assign roles in that group (for example, Owner on the group).
-   Permission to set repository Actions variables and run the [image workflow](../.github/workflows/combined-webapp-deploy.yml) on `main`.
-   A Discord application with a bot installed in the guilds it will serve, and a Google service-account JSON key for spreadsheet access.

```powershell
$TENANT = Read-Host 'Tenant ID'              # Microsoft Entra tenant for the subscription
$SUBSCRIPTION = Read-Host 'Subscription ID'  # Subscription to deploy into
$RESOURCE_GROUP = Read-Host 'Resource group name to create'
$CLIENT_IPV4 = Read-Host 'Workstation public IPv4 address' # Single IP for psql; no CIDR suffix
$LOCATION = 'westcentralus'                  # All regional resources in both deployments
$DB_ADMIN = 'belle_admin'
$gitCa = 'C:\Program Files\Git\mingw64\etc\ssl\certs\ca-bundle.crt'
$env:PGSSLROOTCERT = if (Test-Path -LiteralPath $gitCa) { $gitCa } else { 'system' }
```

Keep this terminal open. All database connections use `sslmode=verify-full`. `PGSSLROOTCERT` selects Git for Windows' trusted CA bundle when present, or the system roots (`psql` 17+). For a different trusted PEM bundle, set `$env:PGSSLROOTCERT` to its path.

Choose a region with quota for one Linux B1 App Service worker and one PostgreSQL Flexible Server (`Standard_B1ms`). Both deployments use `$LOCATION` so the app and database are in the same region. Sign in, confirm the subscription, then create the group and register the providers:

```powershell
az login --tenant $TENANT
az account show --subscription $SUBSCRIPTION --query '{subscription:name,tenant:tenantId}' -o table
az group create --subscription $SUBSCRIPTION --name $RESOURCE_GROUP --location $LOCATION --output none
foreach ($provider in 'Microsoft.ContainerRegistry', 'Microsoft.ManagedIdentity', 'Microsoft.KeyVault', 'Microsoft.DBforPostgreSQL', 'Microsoft.Network', 'Microsoft.Web', 'Microsoft.OperationalInsights', 'Microsoft.Insights') {
  az provider register --subscription $SUBSCRIPTION --namespace $provider --wait
  if ($LASTEXITCODE -ne 0) { throw "Could not register $provider." }
}
```

## Deployment 1: Create the foundation

The template generates globally scoped names for the registry, PostgreSQL server, and vaults from the same `uniqueString(resourceGroup().id)` suffix. The vaults are named `kv-prod-<suffix>` and `kv-staging-<suffix>`.

Generate and save the PostgreSQL administrator password in your password manager. Azure CLI prompts for `administratorLoginPassword` when you run the command; enter it at the hidden prompt rather than on the command line.

```powershell
az deployment group create --subscription $SUBSCRIPTION -g $RESOURCE_GROUP -n combined-foundation `
  -f infra\combined-foundation.bicep --confirm-with-what-if --what-if-result-format ResourceIdOnly `
  --parameters location=$LOCATION clientIPv4=$CLIENT_IPV4 `
  --query properties.outputs
```

Review the preview before approving: one Basic registry, two managed identities with GitHub federation and registry roles, two RBAC vaults with one production read grant, and **one** billable PostgreSQL server with both logical databases and a single-IP firewall rule. No app or App Service plan yet.

After the foundation succeeds, load its outputs for the remaining steps:

```powershell
$foundation = az deployment group show --subscription $SUBSCRIPTION -g $RESOURCE_GROUP -n combined-foundation --query properties.outputs -o json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or -not $foundation.hostname.value -or -not $foundation.serverName.value) { throw 'Could not load the foundation database outputs.' }
$SERVER = $foundation.serverName.value
$DB_HOST = $foundation.hostname.value
$PG_TARGET = "host=$DB_HOST sslmode=verify-full"
$REGISTRY = $foundation.registryName.value
$VAULT = $foundation.prodVaultName.value
$STAGING_VAULT = $foundation.stagingVaultName.value
```

### Publish the first image

In GitHub, set these **repository Actions variables** under **Settings > Secrets and variables > Actions > Variables**:

| Variable                   | Value                                                                           |
| -------------------------- | ------------------------------------------------------------------------------- |
| `COMBINED_CLIENT_ID`       | Foundation output `githubClientId` (Azure identity, not Discord application ID) |
| `COMBINED_TENANT_ID`       | `tenantId`                                                                      |
| `COMBINED_SUBSCRIPTION_ID` | `subscriptionId`                                                                |
| `COMBINED_RESOURCE_GROUP`  | Value of `$RESOURCE_GROUP`                                                      |
| `COMBINED_ACR_NAME`        | `registryName`; set last to enable publishing                                   |

Leave `COMBINED_WEB_APP` **unset**. Run **Deploy combined bot and puzzlehunt service** manually on `main` to publish the first image. Copy its full SHA tag from the run summary. No Docker engine is needed on your workstation.

### Create the database logins

From your allow-listed workstation, confirm the new server and both application databases:

```powershell
az postgres flexible-server show --subscription $SUBSCRIPTION -g $RESOURCE_GROUP -n $SERVER --query "{server:name,host:fullyQualifiedDomainName,admin:administratorLogin}" -o table
az postgres flexible-server db list --subscription $SUBSCRIPTION -g $RESOURCE_GROUP --server-name $SERVER --query '[].name' -o tsv
```

Check that the hostname and admin login match `$DB_HOST` and `$DB_ADMIN`, and that `belle_puzzles` and `belle_puzzles_staging` are listed, before running SQL.

```powershell
psql -X -U $DB_ADMIN -d "$PG_TARGET dbname=postgres" -f infra\postgres-access.sql
```

After the script succeeds, open an interactive admin session:

```powershell
psql -X -U $DB_ADMIN -d "$PG_TARGET dbname=postgres"
```

The script grants `belle_app` access to production and `belle_staging` access to staging. Neither can connect to the other application database or change its own schema. The script doesn't set passwords. Generate a distinct password for each login in your password manager, then set them at the interactive `psql` prompt:

```text
\password belle_app
\password belle_staging
\q
```

### Populate the runtime vaults

In the Azure portal, open each vault's **Access control (IAM)** and grant the operator populating it **Key Vault Secrets Officer** at vault scope. The foundation grants the Web App identity (`belle-combined-pull`) **Key Vault Secrets User** on production only. It can read every secret there, so keep the PostgreSQL administrator password in your password manager, not in the runtime vault. The GitHub identity needs no secret access. For local development, grant developers **Key Vault Secrets User** on staging only.

Back in PowerShell, print the database URL templates with the hostname filled in:

```powershell
"postgresql://belle_app:ENCODED_PASSWORD@${DB_HOST}/belle_puzzles?sslmode=verify-full"
"postgresql://belle_staging:ENCODED_PASSWORD@${DB_HOST}/belle_puzzles_staging?sslmode=verify-full"
```

Replace `ENCODED_PASSWORD` with the URL-encoded password **in the Key Vault portal, not the shell**. Store the first URL as `database-url` in `$VAULT` and the second under the same secret name in `$STAGING_VAULT`.

Create these four secrets in the production vault. Enter values through the portal so they don't appear in shell history.

| Secret name                | App setting                | Value                                                                                  |
| -------------------------- | -------------------------- | -------------------------------------------------------------------------------------- |
| `database-url`             | `DATABASE_URL`             | Full production runtime URL from the preceding step, including `?sslmode=verify-full`. |
| `discord-token`            | `DISCORD_TOKEN`            | Raw bot token for the Discord application.                                             |
| `puzzlehunt-service-token` | `PUZZLEHUNT_SERVICE_TOKEN` | Random service token with at least 32 non-whitespace characters.                       |
| `google-api-key`           | `GOOGLE_API_KEY`           | Entire Google service-account JSON, not just the private key.                          |

Use staging-specific credentials for local development; keep the staging Discord application or test guilds separate from production.

### Initialize and verify both databases

Run the schema once on **each empty database**, as `$DB_ADMIN`. This is the same role that set the default table and sequence privileges. Each command applies the schema in a single transaction.

```powershell
psql -X -v ON_ERROR_STOP=1 -1 -U $DB_ADMIN -d "$PG_TARGET dbname=belle_puzzles_staging" -f packages\puzzlehunt-model\src\postgres\schema.sql
psql -X -v ON_ERROR_STOP=1 -1 -U $DB_ADMIN -d "$PG_TARGET dbname=belle_puzzles" -f packages\puzzlehunt-model\src\postgres\schema.sql
```

Verify with fresh connections (passwords are prompted for, not placed on the command line):

```powershell
psql -X -U belle_staging -d "$PG_TARGET dbname=belle_puzzles_staging" -c "SELECT current_database(), current_user, count(*) FROM hunts"
psql -X -U belle_app -d "$PG_TARGET dbname=belle_puzzles" -c "SELECT current_database(), current_user, count(*) FROM hunts"
```

Both commands above should succeed. Both cross-database attempts below must fail with **permission denied for database** (not a password or TLS error):

```powershell
psql -X -U belle_staging -d "$PG_TARGET dbname=belle_puzzles" -c "SELECT 1"
psql -X -U belle_app -d "$PG_TARGET dbname=belle_puzzles_staging" -c "SELECT 1"
```

## Deployment 2: Create the Web App, then enable deployment

Deploy the published image to an always-on, single-worker Linux B1 plan. The Web App defaults to `combined-puzzlehunt-service`; if that global name is taken, pass `webAppName` in `--parameters`. The browser reaches the app over public HTTPS. The app reaches PostgreSQL over a VNet and private endpoint; private DNS resolves the same hostname used in `database-url`.

This deployment also creates `belle-puzzles-logs`, a pay-as-you-go Log Analytics workspace with 30-day retention, and a Web App diagnostic setting named `container-console`. It collects only the bot and API container's console output, not HTTP access logs or metrics. No portal setup or application instrumentation is required.

**If you only need logging on an existing host, use the [logging-only deployment](#enable-console-logging-on-an-existing-host) instead.** The full Web App template manages the VNet's entire subnet list; redeploying it can remove subnets added by other projects, even in incremental mode.

```powershell
$sha = Read-Host 'Published 40-character commit SHA'
$discordId = Read-Host 'Discord application ID'
$guilds = Read-Host 'Comma-separated Discord guild IDs (leave blank to serve all installed guilds)'
az deployment group create --subscription $SUBSCRIPTION -g $RESOURCE_GROUP -n combined-webapp `
  -f infra\combined-webapp.bicep --confirm-with-what-if --what-if-result-format ResourceIdOnly `
  --parameters location=$LOCATION registryName=$REGISTRY postgresServerName=$SERVER imageTag=$sha discordClientId=$discordId guildIds=$guilds keyVaultName=$VAULT `
  --query properties.outputs
```

App Service resolves the four Key Vault references at runtime; the deployment takes names, not secret values. In the Web App's environment variables, verify that all four references show as resolved.

After deployment succeeds, check both endpoints using the URL from that deployment:

```powershell
$appUrl = az deployment group show --subscription $SUBSCRIPTION -g $RESOURCE_GROUP -n combined-webapp --query properties.outputs.url.value -o tsv
Invoke-RestMethod "$appUrl/liveness"
Invoke-RestMethod "$appUrl/puzzlehunt/liveness"
```

If startup fails, open the Web App in the Azure portal and select **Monitoring > Log stream** for live output. For a process that has already exited, read the most recent container startup log from PowerShell:

```powershell
$WEB_APP = az deployment group show --subscription $SUBSCRIPTION -g $RESOURCE_GROUP -n combined-webapp --query properties.outputs.webAppName.value -o tsv
az webapp log startup show --subscription $SUBSCRIPTION -g $RESOURCE_GROUP -n $WEB_APP
```

Look for the `ContainerStream` application error just before the `ContainerStatus` exit message. For database connectivity errors, check the private endpoint's approval status and verify from the app that `$DB_HOST` resolves to an address in `10.42.0.64/27`.

To verify historical logs, open the Log Analytics workspace in the portal, select **Logs**, and run the query below. Allow time for the first new console message to arrive; logs from before the setting was enabled aren't backfilled.

```kusto
AppServiceConsoleLogs
| where TimeGenerated > ago(1h)
| project TimeGenerated, ResultDescription
| order by TimeGenerated desc
| take 50
```

For incident triage and performance queries against these records, see the
[telemetry queries](../packages/puzzlehunt-service/README.md#telemetry-queries-azure-log-analytics).

Once both endpoints return HTTP 200, set the GitHub repository variable `COMBINED_WEB_APP` to the `webAppName` output. Each push to `main` now publishes a SHA-tagged image and updates the app to use it. The workflow changes only the image; App Service handles the rollout. For later Web App infrastructure changes, pass the currently deployed image SHA unless you intend to roll back.

### Enable console logging on an existing host

The [logging template](./combined-logging.bicep) references the existing Web App without redeploying it. Use the app's name (`COMBINED_WEB_APP`) and region. No image SHA, app settings, or database parameters are needed. Adding the diagnostic setting restarts the app, so deploy outside an active hunt.

```powershell
$WEB_APP = Read-Host 'Existing combined Web App name'
az deployment group create --subscription $SUBSCRIPTION -g $RESOURCE_GROUP -n combined-logging `
  -f infra\combined-logging.bicep --mode Incremental --confirm-with-what-if `
  --parameters webAppName=$WEB_APP location=$LOCATION
```

Only the workspace and `container-console` diagnostic setting should be created or updated. Other resources may be listed as ignored (`*`). If the preview proposes changes to the VNet or the Web App itself, cancel. If you already created the workspace under a different name in this group and region, pass `logWorkspaceName` too.

## Deployment 3: Create the Static Web App

Create the Free site in the same resource group. Its template defaults to `centralus`; do not pass the Web App's `$LOCATION`. The template also defines a custom deployment-token reader role and assigns it to `belle-combined-github` on this site only. The operator needs permission to create role definitions and assignments in the group.

```powershell
az deployment group create --subscription $SUBSCRIPTION -g $RESOURCE_GROUP -n combined-static-site `
  -f infra\combined-static-site.bicep --confirm-with-what-if --what-if-result-format ResourceIdOnly `
  --query properties.outputs
```

-   Register the `siteOrigin` output as a Discord OAuth redirect and append it to `PUZZLEHUNT_ALLOWED_ORIGINS` on the combined Web App. Keep that list in `allowedOrigins` on future Web App deployments.
-   The browser calls `GET /api/discord/userId/mutualGuilds` on the combined Web App with the user's Discord OAuth bearer. The Static Web App needs no bot token; after cutover, remove any old `DISCORD_TOKEN` setting from the Static Web App only.
-   Set three GitHub **repository Actions variables**: `COMBINED_STATIC_SITE` to the `staticSiteName` output, `COMBINED_HOST_ORIGIN` to `https://api.belle-puzzles.com` (the production API origin, not `siteOrigin`), and `COMBINED_DISCORD_CLIENT_ID` to the bot's Discord application ID (`$discordId`, not the Azure identity). The website build embeds the API origin; after changing it, redeploy the website. Changing an Azure app setting won't update an existing bundle.
-   [Deploy Postgres puzzlehunt website](../.github/workflows/combined-static-site-deploy.yml) deploys on every push to `main` and can also be run manually on `main`. It reuses the `COMBINED_*` Azure login variables and retrieves the deployment token at runtime; no GitHub secret or portal connection is needed.

Test sign-in, server discovery, an authenticated puzzle edit, and live updates on `siteOrigin` before adding a custom domain.
