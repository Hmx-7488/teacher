# Return v14 minimal local bridge

Only the existing Canvas Agent page SSE protocol and an independent loopback nonce are used. No app credentials/protected APIs, app code/service changes, generation/retries or deletion. Reads/writes by this helper stay in this workspace directory; film files are read-only.

1. Read `connection.json` privately and open its `canvasUrl`. Authenticated shell routes use `x-film-bridge-token`. Fresh `canvas_get_state`, `/snapshot`, then `/freeze-baseline` with `expectedSnapshotSHA256`. All74 node/84 edge full objects must match the designated archived `canvas-handhold-v13-snapshot.json`; top-level viewport/selection may differ. Any graph mismatch stops before apply.
2. Submit `confirm-K15-v14-ops.json`: exactly one note update to `text-handhold-keyframe-v13`, with the user-provided exact title/content. Other fields, images, configs and pending task are immutable. After actual callback, fresh state/snapshot then `/freeze-adopted`. Locks all74/84 and writes `confirmation-K15-v14-audit.json`.
3. UI-upload one actual K16 PNG. `/plan` `{newImages:{K16:<actualID>},noteId:'text-return-keyframe-v14'}`. Only new image layout/natural size correction, exact `policy.newNote`, edge `conn-return-v14-K16-result` from `config-film-workflow-v01-K16-image` and viewport are allowed.
4. `/verify?complete=1` verifies this batch layout:76/85,27 image nodes (26 successes and one preserved needs-review task),30 notes,19 idle configs,0 videos. Whole asset stage remains incomplete; K11 stays pending and K17 is not made.

`verify-return-v14.mjs` reads actual UI ZIP/spec/live only. Spec `images.K16:{id,title,sha256,naturalWidth,naturalHeight,width,x,y}` and `note:{id,x,y,width,height}`. It checks exact K15-only note confirmation, all adopted74/84 unchanged,26 real media hashes, dynamic original K16 PNG dimensions and live/export equality. Counts:16 mother tasks with images,14 confirmed,K11/K16 pending,K17 unmade;17 keyframe PNGs.

Three minimal in-memory protection tests, no fixture media or fake formal PASS reports. HTTP202 is pending; read the real result URL. Late matched callbacks survive SSE close; dispatched applies never replay. `/health` is read-only and `/shutdown` stops this helper alone once no apply remains.
