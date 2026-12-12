# Working on this site

The repository is the site. Pages publishes a Git archive of the tested commit. Keep the private
full-text source cache outside the checkout. The [source table](README.md#edit-or-regenerate) maps
each published dataset and figure to its generator.

- Keep the opening comparison readable before the studies load. After changing a caption or its
  data, run `npm run test:browser -- tests/experiments.spec.js` to check the published examples.
- Preserve experiment fragments, bibliography pair links and existing downloads. Navigation,
  keyboard focus and failed requests are covered in `tests/site.spec.js`.
- Keep `docs/leopold.html` usable offline. After an interface change, follow the README to refresh
  its ZIP without refitting the models. `npm run test:unit` compares the files byte for byte.

See [Check a change](README.md#check-a-change) for setup and focused checks.
