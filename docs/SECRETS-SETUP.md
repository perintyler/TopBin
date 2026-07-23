# Setting Up Secrets for Story Generation Worker

Your Anthropic API key from Barry's "personal" profile is now configured for Cloudflare deployment.

## ✅ Current Setup

**Anthropic API Key**: Configured in `terraform/terraform.tfvars`
- Source: Barry personal profile
- Key: `sk-ant-api03-...` (stored in gitignored file)

## 📦 Deployment Methods

### Option 1: Terraform (Recommended)

Terraform will automatically upload secrets to Cloudflare:

```bash
cd terraform

# 1. Fill in remaining values in terraform.tfvars
# - cloudflare_account_id
# - d1_database_id

# 2. Deploy with secrets
terraform init
terraform plan
terraform apply
```

The Anthropic key is already in `terraform.tfvars` and will be securely uploaded to Cloudflare Workers.

### Option 2: Manual via Wrangler CLI

If you prefer manual control:

```bash
# Set Anthropic API key
wrangler secret put ANTHROPIC_API_KEY --name footlama-story-cron
# When prompted, paste your key from terraform/terraform.tfvars

# Optional: Set Serper API key for web search
wrangler secret put SERPER_API_KEY --name footlama-story-cron
```

## 🔒 Security Notes

1. **terraform.tfvars is gitignored** ✅
   - Your secrets won't be committed to git
   - File is listed in `.gitignore`

2. **Secrets in Cloudflare**
   - Once uploaded, secrets are encrypted
   - Not visible in dashboard or API responses
   - Only accessible to your worker at runtime

3. **Key Rotation**
   - If you need to rotate keys, just update `terraform.tfvars`
   - Run `terraform apply` to update Cloudflare

## 🧪 Testing

Test that secrets work:

```bash
# Deploy the worker
cd terraform
terraform apply

# Trigger manually to test
wrangler tail --name footlama-story-cron

# In another terminal, trigger the cron
curl -X POST "https://footlama-story-cron.your-subdomain.workers.dev/__scheduled"
```

## 📝 Required Configuration

Before deploying, you still need to set:

1. **Cloudflare Account ID**
   ```bash
   wrangler whoami  # Shows your account ID
   ```

2. **D1 Database ID**
   ```bash
   wrangler d1 list  # Shows your databases
   ```

Add these to `terraform/terraform.tfvars`:
```hcl
cloudflare_account_id = "your-account-id-here"
d1_database_id        = "your-d1-database-id-here"
```

## 🚀 Quick Deploy

```bash
# 1. Navigate to terraform directory
cd terraform

# 2. Get your Cloudflare account ID
wrangler whoami

# 3. Get your D1 database ID
wrangler d1 list

# 4. Update terraform.tfvars with those IDs

# 5. Deploy everything including secrets
terraform init
terraform apply
```

Done! Your worker will now use the Anthropic API key from your Barry profile.
