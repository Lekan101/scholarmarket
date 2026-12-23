import { NextResponse } from "next/server";
import { getUserFromCookie } from "@/lib/api/auth";
import { getReplayEventsAfter, subscribeUserStream } from "@/lib/stream/eventBus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_INTERVAL_MS = 25_000;

function formatSseEvent(event) {
  return `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

export async function GET(request) {
  const user = await getUserFromCookie(request);
  const userAddress = user?.walletAddress || user?.address;
  if (!user || !userAddress) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const lastEventId = request.headers.get("last-event-id");
  const encoder = new TextEncoder();

  let unsubscribe = () => {};
  let heartbeatTimer = null;

  const stream = new ReadableStream({
    start(controller) {
      const sendRaw = (text) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          // Stream already closed.
        }
      };

      // Replay missed events for this user when Last-Event-ID is provided.
      for (const missed of getReplayEventsAfter(userAddress, lastEventId)) {
        sendRaw(formatSseEvent(missed));
      }

      unsubscribe = subscribeUserStream(userAddress, (event) => {
        sendRaw(formatSseEvent(event));
      });

      heartbeatTimer = setInterval(() => {
        sendRaw(": heartbeat\n\n");
      }, HEARTBEAT_INTERVAL_MS);

      const onAbort = () => {
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      };

      if (request.signal) {
        if (request.signal.aborted) {
          onAbort();
        } else {
          request.signal.addEventListener("abort", onAbort, { once: true });
        }
      }
    },
    cancel() {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      unsubscribe();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
