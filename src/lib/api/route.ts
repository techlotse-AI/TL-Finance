import { Prisma } from "@prisma/client";
import { z } from "zod";

import { apiErrorResponse, ApiError } from "@/lib/api/errors";
import { assertTrustedOrigin } from "@/lib/auth/origin";

/** Default cap for JSON request bodies. Upload routes pass a larger limit. */
export const DEFAULT_MAX_BODY_BYTES = 256 * 1024;

/**
 * Reads the request body with a hard byte cap. The declared Content-Length is
 * rejected up front and the stream is counted as it arrives, so an oversized
 * (or lying, or chunked) body is never buffered whole before validation.
 */
export async function readBodyText(request: Request, maxBytes: number = DEFAULT_MAX_BODY_BYTES): Promise<string> {
  const tooLarge = () => new ApiError(413, "payload_too_large", "The request body is too large.");
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge();
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Parses a size-capped JSON body against a schema, without an origin check. */
export async function parseJsonBody<T extends z.ZodTypeAny>(
  request: Request,
  schema: T,
  options: { maxBytes?: number } = {},
): Promise<z.infer<T>> {
  const text = await readBodyText(request, options.maxBytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApiError(400, "invalid_json", "The request body is not valid JSON.");
  }
  return schema.parse(parsed);
}

export async function readJson<T extends z.ZodTypeAny>(
  request: Request,
  schema: T,
  options: { maxBytes?: number } = {},
): Promise<z.infer<T>> {
  assertTrustedOrigin(request);
  return parseJsonBody(request, schema, options);
}

export function routeError(error: unknown): Response {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return apiErrorResponse(new ApiError(409, "conflict", "A record with these values exists."));
    }

    if (error.code === "P2003") {
      return apiErrorResponse(
        new ApiError(409, "referenced_record", "This record is still referenced."),
      );
    }
  }

  return apiErrorResponse(error);
}

export function json(data: unknown, init?: ResponseInit): Response {
  return Response.json(serialize(data), init);
}

function serialize(value: unknown): unknown {
  if (value instanceof Prisma.Decimal) {
    return value.toFixed(4);
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.map(serialize);
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, nested]) => [
        key,
        serialize(nested),
      ]),
    );
  }

  return value;
}
