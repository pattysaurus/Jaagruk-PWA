import { S3Client, PutObjectCommand, DeleteObjectCommand, CopyObjectCommand } from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';

/**
 * Storage service for uploaded issue images.
 *
 * Phase 1 backend: AWS S3 with bucket-policy-based public read. We do NOT
 * set `ACL: 'public-read'` per object because AWS disables ACLs on new
 * buckets by default. Instead, configure the bucket with a public-read
 * bucket policy (see README) and upload with the bucket default ACL.
 *
 * The interface here (`uploadImage`, `deleteImage`, `publicUrl`) is the
 * seam for swapping providers later (Supabase Storage, Cloudflare R2,
 * etc.) without touching route handlers.
 */

const region = process.env.AWS_REGION;
const bucket = process.env.S3_BUCKET;
const publicBase = (process.env.S3_PUBLIC_BASE_URL || '').replace(/\/$/, '');

let _client = null;
function client() {
  if (_client) return _client;
  if (!region) throw new Error('S3 client misconfigured: AWS_REGION is not set');
  _client = new S3Client({ region });
  return _client;
}

function ensureConfigured() {
  const missing = [];
  if (!region) missing.push('AWS_REGION');
  if (!bucket) missing.push('S3_BUCKET');
  if (!publicBase) missing.push('S3_PUBLIC_BASE_URL');
  if (missing.length) {
    throw new Error(`S3 storage not configured. Missing env: ${missing.join(', ')}`);
  }
}

/**
 * Upload a binary buffer to S3 under a unique key.
 * @param {Buffer} buffer
 * @param {string} contentType  e.g. "image/jpeg"
 * @param {string} [originalName]  used only to derive extension
 * @param {string} [folder='issues']  the S3 folder to upload into
 * @returns {{ key: string, url: string }}
 */
export async function uploadImage(buffer, contentType, originalName, folder = 'issues') {
  ensureConfigured();
  if (!Buffer.isBuffer(buffer)) {
    throw new TypeError('uploadImage expects a Buffer');
  }
  const ext = inferExt(contentType, originalName);
  const key = `${folder}/${randomUUID()}${ext}`;


  await client().send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType,
      // Public read is granted by the bucket policy, not per-object ACL
      // (which AWS disables on new buckets).
    })
  );

  return { key, url: `${publicBase}/${key}` };
}

export async function deleteImage(key) {
  if (!key) return;
  ensureConfigured();
  await client().send(
    new DeleteObjectCommand({ Bucket: bucket, Key: key })
  );
}

/**
 * Copy an image from one key to another within the same bucket.
 * @param {string} sourceKey
 * @param {string} destKey
 */
export async function copyImage(sourceKey, destKey) {
  if (!sourceKey || !destKey) return;
  ensureConfigured();
  await client().send(
    new CopyObjectCommand({
      Bucket: bucket,
      CopySource: `${bucket}/${sourceKey}`,
      Key: destKey,
    })
  );
}

export function publicUrl(key) {
  if (!publicBase) return null;
  return `${publicBase}/${key}`;
}

function inferExt(contentType, originalName) {
  const ct = (contentType || '').toLowerCase();
  if (ct === 'image/jpeg' || ct === 'image/jpg') return '.jpg';
  if (ct === 'image/png') return '.png';
  if (ct === 'image/webp') return '.webp';
  if (ct === 'image/gif') return '.gif';
  if (originalName) {
    const m = originalName.toLowerCase().match(/\.(jpe?g|png|webp|gif)$/);
    if (m) return m[0];
  }
  return '.jpg';
}
