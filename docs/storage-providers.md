# Selectable file storage

Frameflow supports **MinIO**, **Cloudflare R2**, and **AWS S3** through the same object storage interface. Configure storage connections and credentials in **Settings → File storage** (`/settings/storage`). Manage AI and service credentials separately in **Settings**.

## Configure and select

1. Create private buckets for reference media, derived formats, generated assets, and final renders. Reference media must use a separate bucket. The other three may share a bucket.
2. Select a provider and enter its endpoint/region and bucket names.
   - MinIO: internal endpoint, browser-reachable endpoint, access key and secret key.
   - R2: Account ID (or explicit jurisdiction endpoint), region `auto`, and an R2 S3 Object Read & Write credential covering the selected buckets.
   - AWS S3: AWS region, empty endpoint for native AWS addressing, and either access keys (optional session token) or the execution host's IAM role / standard AWS credential chain. API and Worker hosts must both have the required role permissions.
3. Save the connection, run **Check connection**, then select **Use this storage**. Activation also runs the bucket checks. Tests write/read temporary probe objects and attempt to clean them up; allow DeleteObject to remove those probes.
4. New writes use the selected connection on the next operation. In-progress writes keep their chosen connection.

Connections are versioned when endpoints or bucket settings change. Artifact storage metadata records the connection ID. Switching the write default never makes old files use the new provider accidentally. The original environment connection is captured at first activation for artifacts that predate connection IDs. Do not remove that connection while files still reference it. Use **Rotate credentials** when replacing keys for the same connection, including historical files.

Credentials are stored in the existing server-side Provider secret store and are not returned by the settings API. No bucket is made public. Browser access uses short-lived signed URLs; for MinIO the public endpoint must be reachable by the browser. Cloud S3 API endpoints normally use the same endpoint for server and browser. Set bucket CORS when browser integrations require it; activation does not change bucket policies.

## Existing-file migration via CLI

The CLI streams each object from its original storage to the target without a full-size temporary file on the Docker disk. It reads the destination bytes back to verify SHA-256 and byte count before switching the Artifact locator. ID, SHA-256, lineage, WorkflowVersion and Run content remain unchanged. Old locations are recorded in `storage_history`.

Rerun the command to resume an interrupted migration. The CLI skips completed objects and checks the checksum of any existing destination object. A failed verification leaves the original locator untouched. Concurrent locator changes fail closed.

**Source objects are retained.** File migration does not by itself reclaim MinIO disk space. Review verified migration results before a separate source-cleanup operation. Database and media-processing temporary space remain local.

Run the first command to preview the plan. Add `--apply` to migrate the files.

```bash
# Run on the API host / container with its database configuration.
python -m app.storage_migration --target storagep_CONNECTION_ID
python -m app.storage_migration --target storagep_CONNECTION_ID --apply
```

To move back, pass the original connection ID as `--target`. Existing matching objects are verified and reused.

## Environment-only deployments

Existing `STORAGE_PROVIDER`, endpoint, credential and bucket environment variables remain the fallback until a stored connection is activated. AWS S3 permits an empty endpoint and supports the SDK credential chain. `STORAGE_SESSION_TOKEN` and `STORAGE_ADDRESSING_STYLE` are available for environment-based deployments. The DB-selected connection is shared by Local and Temporal workers; it does not depend on vendor-specific Node configuration.

Tests cover secret redaction, immutable connection versions, activation failure, IAM-role configuration, key rotation, old reads and signed URLs after switching providers, streamed migration, hash mismatch, resume, and R2-to-S3 switching.

Cloud-selected file storage also hosts new LoRA training ZIPs in the generation bucket, so AWS S3 users do not need an R2 account for that path. External trainers require a publicly reachable signed URL. Existing local-environment deployments retain the legacy dedicated R2 training connection as a compatibility fallback; previously created training snapshots are unchanged.
