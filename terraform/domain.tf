# footlama.studio → footlama worker
resource "cloudflare_workers_domain" "footlama" {
  account_id = var.cloudflare_account_id
  zone_id    = cloudflare_zone.footlama.id
  hostname   = "footlama.studio"
  service    = "footlama"
}
