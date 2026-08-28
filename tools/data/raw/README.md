# Curated run submissions

Drop `*.json` files here, each a `RawRunFile` (`{ "schemaVersion": 1, "runs": [...] }`).

**This directory is intentionally empty of run data.** Anything placed here is
treated by the builder as a real, digitized source run and can promote a bracket
to `status: "measured"`. Only put genuinely sourced material here.

Schema examples live in `tools/data/examples/` instead, which the builder does
**not** read.

Workflow:

```bash
npm run data:validate   # check submissions, see why any were rejected
npm run data:build      # rebuild src/core/curves/data/*.json
npm run data:coverage   # regenerate docs/PROVENANCE.md
```

See `docs/DATA_PIPELINE.md` for the digitization routes and the field-by-field
schema.
