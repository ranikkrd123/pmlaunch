import {
  AbortMultipartUploadCommand, CompleteMultipartUploadCommand, CreateMultipartUploadCommand, DeleteObjectCommand,
  GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client, UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env.js';

const Bucket = env.S3_BUCKET;
const client = new S3Client({
  region: env.S3_REGION,
  endpoint: env.S3_ENDPOINT || undefined,
  forcePathStyle: env.S3_FORCE_PATH_STYLE,
  requestChecksumCalculation: 'WHEN_REQUIRED', // R2, MinIO and others do not all support the newer default checksums
  // Without explicit keys the SDK uses its normal chain (instance role, profile, ...).
  ...(env.S3_ACCESS_KEY_ID && { credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY } }),
});
const range = ({ start, end }) => `bytes=${start}-${end ?? ''}`;

export const s3 = {
  driver: 's3',
  put: (Key, Body, ContentType) => client.send(new PutObjectCommand({ Bucket, Key, Body, ContentType })),
  async read(Key, start, length) {
    const res = await client.send(new GetObjectCommand({ Bucket, Key, Range: range({ start, end: start + length - 1 }) }));
    return Buffer.from(await res.Body.transformToByteArray());
  },
  async size(Key) { return (await client.send(new HeadObjectCommand({ Bucket, Key }))).ContentLength; },
  async stream(Key, r) { return (await client.send(new GetObjectCommand({ Bucket, Key, Range: r && range(r) }))).Body; },
  remove: (Key) => client.send(new DeleteObjectCommand({ Bucket, Key })),
  signedUrl: (Key, { mime, disposition, expiresIn }) =>
    getSignedUrl(client, new GetObjectCommand({ Bucket, Key, ResponseContentType: mime, ResponseContentDisposition: disposition }), { expiresIn }),

  async createMultipart(Key, _id, ContentType) {
    return (await client.send(new CreateMultipartUploadCommand({ Bucket, Key, ContentType }))).UploadId;
  },
  async putPart({ key, storageUploadId, partNumber, body }) {
    const res = await client.send(new UploadPartCommand({ Bucket, Key: key, UploadId: storageUploadId, PartNumber: partNumber, Body: body }));
    return res.ETag;
  },
  completeMultipart: ({ key, storageUploadId, parts }) => client.send(new CompleteMultipartUploadCommand({
    Bucket, Key: key, UploadId: storageUploadId,
    MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
  })),
  abortMultipart: ({ key, storageUploadId }) => client.send(new AbortMultipartUploadCommand({ Bucket, Key: key, UploadId: storageUploadId })),
};
