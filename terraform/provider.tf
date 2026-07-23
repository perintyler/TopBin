# Cloudflare Provider Configuration

terraform {
  required_version = ">= 1.0"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 4.0"
    }
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }

  # Optional: Configure remote backend for state management
  # Uncomment and configure based on your setup (Terraform Cloud, S3, etc.)
  #
  # backend "remote" {
  #   organization = "your-org"
  #   workspaces {
  #     name = "footlama-cloudflare"
  #   }
  # }
  #
  # Or S3:
  # backend "s3" {
  #   bucket = "your-terraform-state"
  #   key    = "footlama/cloudflare.tfstate"
  #   region = "us-east-1"
  # }
}

provider "google" {
  # Authenticates via: GOOGLE_APPLICATION_CREDENTIALS or gcloud auth application-default login
  project               = "footlama-prod"
  region                = "us-central1"
  user_project_override = true
  billing_project       = "footlama-prod"
}

provider "cloudflare" {
  # Authentication options (choose one):
  #
  # Option 1: API Token (Recommended)
  # Set via environment variable: CLOUDFLARE_API_TOKEN
  # Or specify directly (not recommended for production):
  # api_token = var.cloudflare_api_token
  #
  # Option 2: API Key + Email
  # Set via environment variables: CLOUDFLARE_API_KEY and CLOUDFLARE_EMAIL
  # Or specify directly (not recommended for production):
  # api_key = var.cloudflare_api_key
  # email   = var.cloudflare_email
}
