import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
// `ms` is how long one try may take. Without throwOnRequestTimeout the SDK only warns.
const client = (ms = 10000) =>
  new S3Client({
    region: process.env.AWS_REGION || "auto",
    endpoint: process.env.RELAY_S3_ENDPOINT || undefined,
    forcePathStyle: !!process.env.RELAY_S3_ENDPOINT,
    maxAttempts: 2,
    requestHandler: {
      connectionTimeout: 3000,
      requestTimeout: ms,
      socketTimeout: ms,
      throwOnRequestTimeout: true,
    },
  });
export const upload = (Bucket, Key, Body, ContentType, ms) =>
  client(ms).send(new PutObjectCommand({ Bucket, Key, Body, ContentType }));
export async function download(Key) {
  const item = await client().send(
    new GetObjectCommand({ Bucket: process.env.RELAY_MEDIA_BUCKET, Key }),
  );
  return item.Body.transformToByteArray();
}
export async function remove(Key, abortSignal) {
  await client().send(
    new DeleteObjectCommand({ Bucket: process.env.RELAY_MEDIA_BUCKET, Key }),
    { abortSignal },
  );
}
