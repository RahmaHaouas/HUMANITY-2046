HUMANITY 2046 — Seed Dataset v1

Files
- humanity2046_dataset_v1.json: nested JSON ready for application integration.
- humanity2046_dataset_v1.csv: flat spreadsheet-friendly version.

Contents
- 60 starter records: 10 per theme.
- Themes: health, ai, energy, digital, space, humanity.
- Historical coverage: selected milestones from 2006 to 2025.
- Language: English.

Important data-quality notes
1. This is a starter corpus, not an exhaustive history of 2006–2026.
2. Every record is marked review_required. Check the linked source and confirm exact dates, wording, people and impact before publishing.
3. Some sources are institutional timelines or broad pages, not item-specific evidence. Replace them with precise references where possible.
4. The record about multimodal AI (AI-010) is deliberately flagged as a broad trend and needs a more specific milestone before publication.
5. The records about energy trends and policy are not necessarily inventions; they represent important transitions or collective achievements.
6. No image is embedded. Add only images or 3D assets with verified reuse rights. Record creator, license, attribution and source URL.
7. For future years 2026–2046, create separate records with status='fiction' or 'future_scenario'. Never mix forecasts with verified historical events.

Suggested integration
- Use `records` as the array in the JSON file.
- Filter by `theme`, `year`, and `status`.
- Use `source.url` to show citations in the exhibit detail panel.
- Keep `validation_status` until a human curator approves each record.
