# Atlas website

English is the default at `/`. Traditional Chinese uses the `/zh/` prefix. For every change to visitor-facing content in `atlas-site/`, review Traditional Chinese and English together. Edit the paired entries in `lib/copy.json` and `lib/datasets.json` and use the shared page components. Check that both versions convey the same claims, release status, dataset names, fields, units, dates and links. Keep native filenames, identifiers and source records intact.

Run `npm --prefix atlas-site run build` before publishing website edits. The build checks translation pairs and the six localized routes. Review the changed text in both languages for meaning as well. When changing navigation or filters, verify that switching languages preserves the current section and query.
