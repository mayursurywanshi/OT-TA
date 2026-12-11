# OT-TA project requirements

- OT-TA is a private, non-commercial personal project developed exclusively for the owner's father, its only user.
- No sales, advertising, monetization, commercial distribution, shared services, or subscription costs.
- Keep the implementation simple. Reuse the existing desktop app and private gateway.
- Automatic retrieval of real train timings is required for final delivery. Manual entry remains available when lookup or data is unavailable.
- Keep provider credentials server-side. Retain the existing RailCore account and Free plan. Enable live lookup only if that account permits the intended sole user and workflow. Use a private, owner-prepared `.env` beside `Start-OT-TA.cmd` for the fixed Cloudflare endpoint and gateway token. Load it in Electron main using the portable application location. Keep it out of Git and general builds, never log it, and preserve it and saved data on updates. Daily use requires no token attachment, DPAPI restoration or configuration.
- Preserve the paper register, automatic calculations, USB-local records, A4 printing, PDF export, and existing evidence.
- Activate production only within the applicable provider entitlement and with a verified supported runtime.

- Display only station codes in the From and To columns of editable and saved rows, continuation rows, Print Preview, PDF export and printed output. Keep station names in records where available.

- Continuous train duties have one Sign On on the first train and one Sign Off when completed. A duty can be saved open. Include waiting between linked trains, keep intermediate signs blank, allocate each date once on its last relevant row, and recalculate progressive hours after changes. A full intervening date contributes 24:00. Keep genuine overlaps invalid and carry the calculation across adjacent register periods without double counting.

- During ordinary entry, continue a clearly open duty automatically. When inferred signing times or a revisable Sign Off leave the relationship uncertain, ask a simple Yes/No question. Never infer continuity from an overlap alone or override a confirmed signing boundary. Review saved journeys as a proposed sequence, without requiring a manual linking checklist.
