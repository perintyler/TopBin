output "zone_id" {
  value = cloudflare_zone.footlama.id
}

output "zone_nameservers" {
  value = cloudflare_zone.footlama.name_servers
}
