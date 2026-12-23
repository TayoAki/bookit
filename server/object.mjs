import fs from "node:fs/promises";
import {
  S3Client,
  PutObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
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
// Copies a file of any size to a bucket. S3 takes at most 5 GB at once, and Node reads at most
// 2 GB, so a large one goes in parts, of which there may be 10,000.
const PART = 16 * 2 ** 20;
export async function uploadFile(Bucket, Key, name, part = PART) {
  const file = await fs.open(name),
    // Each part has two minutes, and a second try.
    s3 = client(120000),
    at = { Bucket, Key };
  try {
    const { size } = await file.stat(),
      step = Math.max(part, Math.ceil(size / 10000)),
      read = async (from) => {
        const bytes = Buffer.alloc(Math.min(step, size - from));
        for (let n = 0; n < bytes.length;) {
          const { bytesRead } = await file.read(
            bytes,
            n,
            bytes.length - n,
            from + n,
          );
          if (!bytesRead) throw Error("The file became shorter.");
          n += bytesRead;
        }
        return bytes;
      };
    if (size <= step)
      return await s3.send(
        new PutObjectCommand({ ...at, Body: await read(0) }),
      );
    const { UploadId } = await s3.send(
      new CreateMultipartUploadCommand({ ...at, ChecksumAlgorithm: "CRC32" }),
    );
    try {
      const Parts = [];
      for (let from = 0; from < size; from += step) {
        const PartNumber = Parts.length + 1,
          { ETag, ChecksumCRC32 } = await s3.send(
            new UploadPartCommand({
              ...at,
              UploadId,
              PartNumber,
              Body: await read(from),
              ChecksumAlgorithm: "CRC32",
            }),
          );
        Parts.push({ PartNumber, ETag, ChecksumCRC32 });
      }
      await s3.send(
        new CompleteMultipartUploadCommand({
          ...at,
          UploadId,
          MultipartUpload: { Parts },
        }),
      );
    } catch (e) {
      // What is there of it would be paid for every month.
      await s3
        .send(new AbortMultipartUploadCommand({ ...at, UploadId }))
        .catch(() => {});
      throw e;
    }
  } finally {
    await file.close();
  }
}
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
