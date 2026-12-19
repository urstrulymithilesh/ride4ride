import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * sendMessage validation tests. The length bound, image-path scoping, and
 * signed-out handling are mocked at the auth/client boundaries; the
 * assertions pin the validation order (cheap checks before the DB round
 * trip) and the friendly error contract.
 */
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

vi.mock("@/lib/auth", () => ({
  getUser: async () => state.user,
}));

vi.mock("@/lib/rate-limit", () => ({
  takeUserRateLimit: async () => true,
  takeRateLimit: async () => true,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({
      insert: (row: object) => {
        state.inserted.push(row);
        return {
          select: () => ({
            single: async () =>
              state.failInsert
                ? { data: null, error: { message: "denied" } }
                : { data: { id: "m1", ...row }, error: null },
          }),
        };
      },
      // Reply-target lookup (and the post-insert conversation read in
      // the push block, which tolerates this shape and skips).
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: state.replyTarget, error: null }),
        }),
      }),
    }),
    rpc: async () => ({ data: null, error: null }),
  }),
}));

const state: {
  user: { id: string } | null;
  inserted: Array<object>;
  failInsert: boolean;
  replyTarget: { conversation_id: string } | null;
} = {
  user: { id: "user-1" },
  inserted: [],
  failInsert: false,
  replyTarget: { conversation_id: "conv-1" },
};

const { sendMessage } = await import("@/app/chat/actions");

const convo = "conv-1";

beforeEach(() => {
  state.user = { id: "user-1" };
  state.inserted = [];
  state.failInsert = false;
  state.replyTarget = { conversation_id: "conv-1" };
});

describe("sendMessage", () => {
  it("rejects signed-out senders without touching the DB", async () => {
    state.user = null;
    const r = await sendMessage({
      conversationId: convo,
      body: "hi",
      imagePath: null,
    });
    expect(r.error).toBeDefined();
    expect(state.inserted).toHaveLength(0);
  });

  it("rejects empty messages", async () => {
    const r = await sendMessage({
      conversationId: convo,
      body: "   ",
      imagePath: null,
    });
    expect(r.error).toBeDefined();
    expect(state.inserted).toHaveLength(0);
  });

  it("rejects over-long text", async () => {
    const r = await sendMessage({
      conversationId: convo,
      body: "x".repeat(2001),
      imagePath: null,
    });
    expect(r.error).toContain("2000 characters or fewer");
    expect(state.inserted).toHaveLength(0);
  });

  it("rejects image paths outside the conversation folder", async () => {
    const r = await sendMessage({
      conversationId: convo,
      body: "",
      imagePath: "other-convo/evil.mp4",
    });
    expect(r.error).toBeDefined();
    expect(state.inserted).toHaveLength(0);
  });

  it("sends text and returns the row", async () => {
    const r = await sendMessage({
      conversationId: convo,
      body: "hello",
      imagePath: null,
    });
    expect(r.error).toBeUndefined();
    expect(r.message).toMatchObject({ body: "hello" });
  });

  it("maps DB failure to the friendly error", async () => {
    state.failInsert = true;
    const r = await sendMessage({
      conversationId: convo,
      body: "hello",
      imagePath: null,
    });
    expect(r.error).toBe("Couldn't send the message. Please try again.");
  });

  it("replies with reply_to_id when the target is in this conversation", async () => {
    const r = await sendMessage({
      conversationId: convo,
      body: "sounds good",
      imagePath: null,
      replyToId: "m0",
    });
    expect(r.error).toBeUndefined();
    expect(state.inserted[0]).toMatchObject({ reply_to_id: "m0", body: "sounds good" });
  });

  it("rejects a reply target from another conversation without inserting", async () => {
    state.replyTarget = { conversation_id: "other-convo" };
    const r = await sendMessage({
      conversationId: convo,
      body: "sounds good",
      imagePath: null,
      replyToId: "mX",
    });
    expect(r.error).toBe("Couldn't reply to that message.");
    expect(state.inserted).toHaveLength(0);
  });

  it("rejects a missing reply target without inserting", async () => {
    state.replyTarget = null;
    const r = await sendMessage({
      conversationId: convo,
      body: "sounds good",
      imagePath: null,
      replyToId: "gone",
    });
    expect(r.error).toBe("Couldn't reply to that message.");
    expect(state.inserted).toHaveLength(0);
  });
});
