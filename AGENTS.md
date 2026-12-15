# Atlas website

English is the default at `/`. Traditional Chinese uses the `/zh/` prefix. For every change to visitor-facing content in `atlas-site/`, review Traditional Chinese and English together. Edit the paired entries in `lib/copy.json` and `lib/datasets.json` and use the shared page components. Check that both versions convey the same claims, release status, dataset names, fields, units, dates and links. Keep native filenames, identifiers and source records intact.

Run `npm --prefix atlas-site run build` before publishing website edits. The build checks translation pairs and all 26 localized pages. Review the changed text in both languages for meaning as well. When changing navigation or filters, verify that switching languages preserves the current section and query.

## Local commits

After completing and checking a requested change, automatically commit the task's changes locally on `main` unless the user gives different instructions. Review the staged diff and keep unrelated edits, credentials, generated files and private data out of the commit. Leave pushing and deployment to a separate user request.

Explain non-obvious decisions and edge cases in code comments. Give each commit a descriptive subject and a body covering the reason for the change, important behavior and verification performed.
