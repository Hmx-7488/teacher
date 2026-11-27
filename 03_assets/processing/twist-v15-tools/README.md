# Twist v15 guarded local bridge

This workspace-only temporary helper uses the existing Canvas Agent page SSE protocol and an independent loopback nonce. It does not operate UI, read app credentials/protected APIs, modify app code/services, generate/retry, delete or write film files.

1. Privately read `connection.json.canvasUrl`. Fresh `canvas_get_state` through `/tools`, `/snapshot`, then `/freeze-baseline` with current SHA256. Full76 node/85 edge objects must match the archived `canvas-return-v14-snapshot.json`; only top viewport/selection may differ. Mismatch stops read-only.
2. Submit `confirm-K16-v15-ops.json`: exactly one authorized note title/content update, using root's exact supplied strings. All other fields/images/configs/task/edges remain unchanged. Actual callback, fresh state/snapshot then `/freeze-adopted` locks76/85.
3. UI-upload one actual K17 PNG. Register `/plan` `{newImages:{K17:<actualID>},noteId:'text-twist-keyframe-v15'}`. Permit only that new image's layout/natural dimensions, exact `policy.newNote`, unique `conn-twist-v15-K17-result` from `config-film-workflow-v01-K17-image`, and viewport.
4. `/verify?complete=1` verifies batch layout only:78/86,28 image nodes (27 successful media plus preserved needs-review task),31 notes,19 idle configs,0 videos. K11/K17 remain pending human review, so whole asset stage is not complete.

`verify-twist-v15.mjs` reads actual UI ZIP/spec/live. Spec `images.K17:{id,title,sha256,naturalWidth,naturalHeight,width,x,y}` and `note:{id,x,y,width,height}`. It checks exact K16 confirmation, all adopted76/85 objects unchanged,27 real media hashes, dynamic K17 original PNG dimensions, live/export equality, K11 pending and original task metadata retained. All17 mother tasks now have images,15 confirmed,K11/K17 pending;18 keyframe PNGs because K14 has two variants in one task.

Three minimal in-memory guard tests; no fixture media or fabricated formal reports. HTTP202 means pending; retrieve the real callback result. Known client identities retain late callbacks after SSE close; dispatched applies never replay. Authenticated shell requests use `x-film-bridge-token`; `/health` is read-only and `/shutdown` stops this helper alone when no apply remains.
