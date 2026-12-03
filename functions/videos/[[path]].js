/**
 * 视频分片：给 /videos/* 补上 Range 支持
 * ---------------------------------------------------------------
 * 问题：Cloudflare Pages 对 *.pages.dev 的静态资源不保证 206。
 * 冷缓存（或者没开分片的 PoP）会带 200 把整个文件吐回来，浏览器
 * 于是认为这个视频「不可跳转」，`video.seekable` 只有 [0, 0]，
 * 进度条一拖就弹回 0 —— 不管用原生控件还是自绘控件都一样。
 *
 * 做法：在 Functions 层接住 /videos/*，先让 ASSETS 自己处理；
 * 它给 206 就直接透传，给的是完整 200 就自己按 Range 切片。
 * 文件都在 1~6MB 这个量级，切片成本可以接受；等以后搬去 R2，
 * 这个文件就可以删掉（R2 原生支持 Range）。
 */

const RANGE_RE = /^bytes=(\d*)-(\d*)$/;

/** 200 也要带 Accept-Ranges，浏览器才敢发 Range 请求 */
function tagRanges(res) {
    if (!res.ok) return res;
    const headers = new Headers(res.headers);
    headers.set("Accept-Ranges", "bytes");
    return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers: headers
    });
}

function badRange(size) {
    return new Response(null, {
        status: 416,
        headers: {
            "Content-Range": "bytes */" + size,
            "Accept-Ranges": "bytes"
        }
    });
}

export async function onRequest(context) {
    const { request, env } = context;

    if (!env.ASSETS) {
        return new Response("这个部署没有 ASSETS 绑定，取不到视频文件", { status: 500 });
    }

    /* 让资源层先看一眼：它要是自己支持分片，就别多此一举 */
    const asset = await env.ASSETS.fetch(request);

    if (request.method !== "GET" || asset.status === 206 || !asset.ok) {
        return tagRanges(asset);
    }

    const raw = request.headers.get("Range");
    if (!raw) return tagRanges(asset);

    const m = RANGE_RE.exec(raw.trim());
    if (!m) return tagRanges(asset);

    const buf = await asset.arrayBuffer();
    const size = buf.byteLength;

    let start = m[1] === "" ? NaN : Number(m[1]);
    let end = m[2] === "" ? NaN : Number(m[2]);

    if (Number.isNaN(start)) {
        /* bytes=-500：只要末尾 500 字节 */
        const tail = Number.isNaN(end) ? 0 : end;
        start = Math.max(0, size - tail);
        end = size - 1;
    } else if (Number.isNaN(end)) {
        end = size - 1;
    }

    if (start >= size || start > end) return badRange(size);
    end = Math.min(end, size - 1);

    const headers = new Headers();
    headers.set("Content-Type", asset.headers.get("Content-Type") || "video/mp4");
    headers.set("Content-Length", String(end - start + 1));
    headers.set("Content-Range", "bytes " + start + "-" + end + "/" + size);
    headers.set("Accept-Ranges", "bytes");
    headers.set("Cache-Control", "public, max-age=3600");

    const etag = asset.headers.get("ETag");
    if (etag) headers.set("ETag", etag);

    return new Response(buf.slice(start, end + 1), { status: 206, headers });
}
