import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
const client = () =>
  new S3Client({
    region: process.env.AWS_REGION || "auto",
    endpoint: process.env.RELAY_S3_ENDPOINT || undefined,
    forcePathStyle: !!process.env.RELAY_S3_ENDPOINT,
  });
export const upload = (Bucket, Key, Body, ContentType) =>
  client().send(new PutObjectCommand({ Bucket, Key, Body, ContentType }));
export async function download(Key) {
  const item = await client().send(
    new GetObjectCommand({ Bucket: process.env.RELAY_MEDIA_BUCKET, Key }),
  );
  return item.Body.transformToByteArray();
}
export async function remove(Key) {
  await client().send(
    new DeleteObjectCommand({ Bucket: process.env.RELAY_MEDIA_BUCKET, Key }),
  );
}
