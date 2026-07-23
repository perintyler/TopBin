# Google Cloud — YouTube Data API v3
#
# Enables the YouTube Data API and creates a restricted API key
# for checking video embeddability in the highlight-cleaner worker.

resource "google_project" "footlama" {
  project_id = "footlama-prod"
  name       = "FootLama"
  org_id     = null
}

resource "google_project_service" "youtube" {
  project = google_project.footlama.project_id
  service = "youtube.googleapis.com"
}

resource "google_project_service" "apikeys" {
  project = google_project.footlama.project_id
  service = "apikeys.googleapis.com"
}

resource "google_project_service" "serviceusage" {
  project = google_project.footlama.project_id
  service = "serviceusage.googleapis.com"
}

resource "google_project_service" "crm" {
  project = google_project.footlama.project_id
  service = "cloudresourcemanager.googleapis.com"
}

resource "google_apikeys_key" "youtube" {
  project      = google_project.footlama.project_id
  name         = "youtube-embed-check"
  display_name = "YouTube Embed Check (highlight-cleaner)"

  restrictions {
    api_targets {
      service = "youtube.googleapis.com"
    }
  }

  depends_on = [google_project_service.youtube, google_project_service.apikeys]
}

output "youtube_api_key" {
  value     = google_apikeys_key.youtube.key_string
  sensitive = true
}
