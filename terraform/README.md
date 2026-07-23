# Terraform Configuration for Story Generation Worker

Manages the Cloudflare Workers infrastructure for match-based story generation.

## 🏗️ What This Manages

- **Worker Script**: `footlama-story-cron` - Story generation worker
- **Cron Trigger**: Runs every 6 hours automatically
- **D1 Bindings**: Connects to your footlama D1 database
- **Secrets**: ANTHROPIC_API_KEY and optional SERPER_API_KEY

## 🚀 Quick Start

### 1. Initialize Terraform
```bash
cd terraform
terraform init
```

### 2. Set Secrets (Choose One Method)

#### Method A: Environment Variables (Recommended for CI/CD)
```bash
export TF_VAR_anthropic_api_key="sk-ant-api03-..."
export TF_VAR_serper_api_key="..."  # Optional
```

#### Method B: Terraform Cloud/Enterprise Variables
Set sensitive variables in your Terraform Cloud workspace:
- `anthropic_api_key` (sensitive)
- `serper_api_key` (sensitive, optional)

#### Method C: Set After Deployment with Wrangler
```bash
# Deploy without secrets first
terraform apply

# Then set secrets manually
wrangler secret put ANTHROPIC_API_KEY --name footlama-story-cron
wrangler secret put SERPER_API_KEY --name footlama-story-cron
```

### 3. Review Plan
```bash
terraform plan
```

### 4. Deploy
```bash
terraform apply
```

## 📋 Configuration Files

```
terraform/
├── provider.tf              # Cloudflare provider setup
├── variables.tf             # Input variables
├── secrets.tf               # Secret management
├── story-worker.tf          # Story generation worker
├── terraform.tfvars.example # Example variables (copy to terraform.tfvars)
├── .gitignore              # Ignore secrets and state files
└── README.md               # This file
```

## 🔧 Customization

### Change AI Model
Edit `terraform.tfvars`:
```hcl
anthropic_model = "claude-3-5-sonnet-20241022"  # Better quality, higher cost
```

### Change Cron Schedule
Edit `terraform.tfvars`:
```hcl
story_cron_schedule = "0 */4 * * *"  # Every 4 hours
```

Or directly in `story-worker.tf`:
```hcl
resource "cloudflare_worker_cron_trigger" "story_generation" {
  schedules = [
    "0 */4 * * *",  # Every 4 hours
    "*/30 * * * *"  # Or every 30 minutes (testing)
  ]
}
```

## 🔑 Authentication

### Cloudflare API Token (Recommended)
```bash
export CLOUDFLARE_API_TOKEN="your-token"
terraform plan
```

Create an API token at: https://dash.cloudflare.com/profile/api-tokens

Required permissions:
- **Account Settings:Read**
- **Workers Scripts:Edit**
- **Workers KV Storage:Edit** (if using KV)
- **D1:Read** (for database binding)

### Cloudflare API Key + Email (Legacy)
```bash
export CLOUDFLARE_API_KEY="your-global-api-key"
export CLOUDFLARE_EMAIL="your-email@example.com"
terraform plan
```

## 🔍 Useful Commands

### Check Current State
```bash
terraform show
```

### List Resources
```bash
terraform state list
```

### View Outputs
```bash
terraform output
```

### Update Worker Only (after code changes)
```bash
terraform apply -target=cloudflare_worker_script.story_cron
```

### Destroy Everything
```bash
terraform destroy
```

## 🔄 Workflow Integration

### GitHub Actions Example
```yaml
name: Deploy Story Worker

on:
  push:
    branches: [main]
    paths:
      - 'story-cron-worker.ts'
      - 'terraform/**'

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3

      - name: Setup Terraform
        uses: hashicorp/setup-terraform@v2

      - name: Terraform Init
        working-directory: ./terraform
        run: terraform init

      - name: Terraform Apply
        working-directory: ./terraform
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          TF_VAR_anthropic_api_key: ${{ secrets.ANTHROPIC_API_KEY }}
          TF_VAR_serper_api_key: ${{ secrets.SERPER_API_KEY }}
        run: terraform apply -auto-approve
```

### GitLab CI Example
```yaml
deploy:
  stage: deploy
  image: hashicorp/terraform:latest
  script:
    - cd terraform
    - terraform init
    - terraform apply -auto-approve
  variables:
    CLOUDFLARE_API_TOKEN: $CLOUDFLARE_API_TOKEN
    TF_VAR_anthropic_api_key: $ANTHROPIC_API_KEY
    TF_VAR_serper_api_key: $SERPER_API_KEY
  only:
    - main
```

## 🐛 Troubleshooting

### Worker Not Deploying?
```bash
# Check if worker script exists
ls -la ../story-cron-worker.ts

# Validate Terraform syntax
terraform validate

# Check provider authentication
terraform providers
```

### Secrets Not Working?
```bash
# Verify secrets are set
wrangler secret list --name footlama-story-cron

# Or via Cloudflare API
curl -X GET "https://api.cloudflare.com/client/v4/accounts/{account_id}/workers/scripts/footlama-story-cron/secrets" \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN"
```

### Cron Not Triggering?
```bash
# Check cron triggers via API
curl -X GET "https://api.cloudflare.com/client/v4/accounts/{account_id}/workers/scripts/footlama-story-cron/schedules" \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN"

# Or view in dashboard
# https://dash.cloudflare.com > Workers & Pages > footlama-story-cron > Triggers
```

## 📊 Monitoring

### View Logs
```bash
wrangler tail footlama-story-cron
```

### Check Recent Runs
```bash
# Via D1
wrangler d1 execute footlama --command="
  SELECT generated_at, match_key, highlight_count
  FROM stories
  ORDER BY generated_at DESC
  LIMIT 10
"
```

### Worker Analytics
View in Cloudflare Dashboard:
- **Workers & Pages** > **footlama-story-cron** > **Metrics**

## 📚 Resources

- [Cloudflare Terraform Provider](https://registry.terraform.io/providers/cloudflare/cloudflare/latest/docs)
- [Cloudflare Workers Docs](https://developers.cloudflare.com/workers/)
- [Terraform Best Practices](https://www.terraform-best-practices.com/)

## 🎯 Next Steps After Deployment

1. **Verify deployment:**
   ```bash
   terraform output
   wrangler tail footlama-story-cron
   ```

2. **Test manually:**
   ```bash
   # Trigger the cron worker
   curl -X POST https://footlama-story-cron.YOUR_SUBDOMAIN.workers.dev/__scheduled
   ```

3. **Monitor first run:**
   ```bash
   wrangler tail footlama-story-cron --format pretty
   ```

4. **Check database:**
   ```bash
   wrangler d1 execute footlama --command="SELECT * FROM stories ORDER BY generated_at DESC LIMIT 5"
   ```
