import { describe, expect, it } from "vitest";
import { codeRequestError } from "./supabase-backend";

describe("refus de la fonction d'envoi des codes", () => {
  it("donne un message clair pour chaque cas", () => {
    expect(codeRequestError("NO_EMAIL").message).toMatch(/Demandez le code par SMS/);
    expect(codeRequestError("TOO_MANY_CODES").message).toMatch(/Trois codes/);
    expect(codeRequestError("SEND_FAILED").message).toMatch(/n’a pas pu partir/);
    expect(codeRequestError("CHANNEL_UNAVAILABLE").code).toBe("LOGIN_UNAVAILABLE");
    expect(codeRequestError("SESSION_EXPIRED").code).toBe("SESSION_EXPIRED");
  });

  it("tant que rien n'est branché, la connexion par code est dite fermée", () => {
    const closed = codeRequestError(undefined);
    expect(closed.code).toBe("LOGIN_UNAVAILABLE");
    expect(closed.message).toMatch(/commander sans compte/);
  });
});
