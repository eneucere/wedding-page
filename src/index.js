import { handleAdminApi } from "./admin.js";
import { error, methodNotAllowed } from "./http.js";
import {
  handleComplete,
  handleConfig,
  handlePart,
  handlePreview,
  handleStart,
} from "./uploads.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    try {
      if (pathname === "/api/config") {
        return request.method === "GET" ? handleConfig(env) : methodNotAllowed();
      }
      if (pathname === "/api/uploads/start") {
        return request.method === "POST" ? await handleStart(request, env) : methodNotAllowed();
      }
      if (pathname === "/api/uploads/part") {
        return request.method === "PUT" ? await handlePart(request, env) : methodNotAllowed();
      }
      if (pathname === "/api/uploads/preview") {
        return request.method === "PUT" ? await handlePreview(request, env) : methodNotAllowed();
      }
      if (pathname === "/api/uploads/complete") {
        return request.method === "POST" ? await handleComplete(request, env) : methodNotAllowed();
      }
      if (pathname.startsWith("/admin/api/")) {
        return await handleAdminApi(request, env);
      }

      return await env.ASSETS.fetch(request);
    } catch (err) {
      console.error("Unhandled Worker error", err);
      if (pathname.startsWith("/api/") || pathname.startsWith("/admin/api/")) {
        return error("Something went wrong. Please try again.", 500);
      }
      return new Response("Something went wrong.", {
        status: 500,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
  },
};
