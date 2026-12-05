# Deploy the combined bot and puzzlehunt service

The [workflow](../.github/workflows/combined-webapp-deploy.yml) builds the `combined` Docker target and publishes `belle-combined:<commit SHA>` to ACR. Once the Web App exists, it updates only the image on each push to `main`. App Service handles the rollout; no stop/start, slot swap, or infrastructure deployment runs in CI. The bot-only Container App and Static Web App workflows are independent.

## 1. Create the registry before the database is ready

Run from the repository root in PowerShell. Use the **destination tenant**, the subscription containing PostgreSQL, and its resource group. Your account needs resource creation and role assignment permissions (for example, Owner on the group). Ensure the `Microsoft.ContainerRegistry`, `Microsoft.ManagedIdentity`, `Microsoft.Network`, and `Microsoft.Web` providers are registered in that subscription.

```powershell
$tenant = '<destination tenant ID>'
$sub = '<destination subscription ID>'
$rg = '<PostgreSQL resource group>'
az login --tenant $tenant
az account show --subscription $sub --query '{subscription:name,tenant:tenantId}' -o table
az deployment group create --subscription $sub -g $rg -n combined-registry `
  -f infra\combined-registry.bicep --confirm-with-what-if --query properties.outputs
```

Review the preview before approving. This stage creates a billable Basic registry and two managed identities, but no app or database. The GitHub identity can push; the app identity can only pull. Neither needs a registry password.

Once the workflow is on `main`, set these **repository Actions variables** under GitHub **Settings > Secrets and variables > Actions > Variables**:

| Variable                   | Value                                                            |
| -------------------------- | ---------------------------------------------------------------- |
| `COMBINED_CLIENT_ID`       | Registry deployment output `githubClientId` (not the Discord ID) |
| `COMBINED_TENANT_ID`       | `tenantId`                                                       |
| `COMBINED_SUBSCRIPTION_ID` | `subscriptionId`                                                 |
| `COMBINED_RESOURCE_GROUP`  | `$rg`                                                            |
| `COMBINED_ACR_NAME`        | `registryName`; set last to enable publishing                    |

Leave `COMBINED_WEB_APP` **unset**. Run **Deploy combined bot and puzzlehunt service** manually on `main` to publish the first image. Copy its full SHA tag from the run summary. No Docker engine is needed on your workstation.

## 2. Prepare PostgreSQL and Discord

- Wait for the server and `belle_puzzles` database. From your allow-listed workstation, verify the destination hostname and run the [one-time schema initializer](../packages/puzzlehunt-service/README.md#set-up-a-new-database) on the fresh database.
- Use a non-admin runtime login. For example, connect as the initializer/owner to `belle_puzzles` in `psql` and run:

    ```sql
    CREATE ROLE belle_app LOGIN;
    \password belle_app
    GRANT CONNECT ON DATABASE belle_puzzles TO belle_app;
    GRANT USAGE ON SCHEMA public TO belle_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO belle_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO belle_app;
    ```

- Use a test Discord application with commands registered, or guilds excluded from the old bot. The new bot will log in when the Web App starts. One App Service worker is not a strict singleton during managed rollouts.

## 3. Create the Web App, then enable deployment

This creates an always-on, single-worker Linux B1 plan, a VNet with a delegated Web App subnet and a separate PostgreSQL private endpoint subnet, and linked private DNS. The browser uses public HTTPS; the app uses the server's regular hostname with `sslmode=verify-full`, resolved privately. No NAT gateway, customer load balancer, public IP resource, or change to the existing PostgreSQL firewall is required.

```powershell
$server = '<existing PostgreSQL server name, not its FQDN>'
$sha = '<published 40-character commit SHA>'
$discordId = '<Discord application ID>'
$guilds = '<comma-separated Discord guild IDs>'
az deployment group create --subscription $sub -g $rg -n combined-webapp `
  -f infra\combined-webapp.bicep --confirm-with-what-if --what-if-result-format ResourceIdOnly `
  --parameters postgresServerName=$server imageTag=$sha discordClientId=$discordId guildIds=$guilds `
  --query properties.outputs
```

Azure CLI prompts for the four missing secure parameters: the runtime database password, Discord bot token, server-only puzzlehunt service token (at least 32 non-whitespace characters), and Google service account JSON (one line). Don't put them in GitHub, shell arguments, or a committed parameter file. For a later infrastructure redeployment, pass the **currently deployed image tag** unless intentionally rolling back.

Check `https://<output hostname>/liveness` and `/puzzlehunt/liveness`. From the App Service SSH/debug console, resolve `<server>.postgres.database.azure.com` and verify the address is in the endpoint subnet (`10.42.0.64/27`), not public. If startup fails, check App Service container logs and the private endpoint connection's approval status.

Finally, set `COMBINED_WEB_APP` to the `webAppName` output. Subsequent pushes update the Web App; to redeploy manually, run the workflow on `main`. When the website is ready, set `PUZZLEHUNT_ALLOWED_ORIGINS` to its exact HTTPS origin (also pass `allowedOrigins` on future infrastructure deployments). Test an authenticated puzzle edit and SSE reconnect through the public hostname before cutover.
