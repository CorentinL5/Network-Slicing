import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export type VerifyToken = (token: string) => Promise<string>;
export interface OidcSettings {
  issuer: string;
  audience: string;
  jwksUrl: string;
}

export function createOidcVerifier(
  settings: OidcSettings,
  keySet?: JWTVerifyGetKey,
): VerifyToken {
  const keys = keySet ?? createRemoteJWKSet(new URL(settings.jwksUrl));
  return async (token) => {
    const { payload } = await jwtVerify(token, keys, {
      issuer: settings.issuer,
      audience: settings.audience,
      algorithms: ["RS256", "ES256"],
      requiredClaims: ["sub", "exp", "iss", "aud"],
    });
    if (
      typeof payload.sub !== "string" ||
      !payload.sub ||
      payload.sub.length > 255 ||
      /[\u0000-\u001f\u007f]/.test(payload.sub)
    ) {
      throw new Error("Invalid subject");
    }
    return payload.sub;
  };
}
