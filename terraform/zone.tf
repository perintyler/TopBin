resource "cloudflare_zone" "footlama" {
  account_id = var.cloudflare_account_id
  zone       = "footlama.studio"
  plan       = "free"
}
