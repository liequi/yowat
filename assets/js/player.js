/* ===========================================================
   yowat · 自定义播放器
   -----------------------------------------------------------
   底子还是 HTML5 的 <video>，只是把浏览器原生控件（controls）关掉，
   自己画一套：进度条拖拽、音量、倍速、清晰度、画中画、全屏、快捷键。

   用法：
     var yp = YowatPlayer.create(document.getElementById("playerBox"), {
         poster: "videos/3/cover.jpg",
         qualities: [
             { key: "360", label: "360p", url: "videos/3/3-360.mp4" },
             { key: "240", label: "240p 省流", url: "videos/3/3-240.mp4" }
         ],
         quality: "360",
         onQualityChange: function (key) { },
         onError: function (key) { }
     });
   =========================================================== */
(function (global) {
    "use strict";

    var ICON = {
        play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6L19 12z" fill="currentColor"/></svg>',
        pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.8h3.6v14.4H7zm6.4 0H17v14.4h-3.6z" fill="currentColor"/></svg>',
        replay: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.6a7.4 7.4 0 1 0 7.3 8.6l-2-.4A5.4 5.4 0 1 1 12 6.6v3L17 5.2 12 1v3.6z" fill="currentColor"/></svg>',
        volHigh: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.4h3.2L11.6 6v12l-4.4-3.4H4z" fill="currentColor"/><path d="M14.2 8.6a4.8 4.8 0 0 1 0 6.8M16.8 6a8.4 8.4 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
        volLow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.4h3.2L11.6 6v12l-4.4-3.4H4z" fill="currentColor"/><path d="M14.2 8.6a4.8 4.8 0 0 1 0 6.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
        volMute: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.4h3.2L11.6 6v12l-4.4-3.4H4z" fill="currentColor"/><path d="M15 9.6l5 4.8M20 9.6l-5 4.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
        expand: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.2V4h5.2M20 9.2V4h-5.2M4 14.8V20h5.2M20 14.8V20h-5.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
        shrink: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.4 4v5.4H4M14.6 4v5.4H20M9.4 20v-5.4H4M14.6 20v-5.4H20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
        pip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.6 5.4h16.8v13.2H3.6z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12.4 11.6h6.2v4.8h-6.2z" fill="currentColor"/></svg>',
        check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.6l4.6 4.4L19 6.6" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    };

    function clamp(n, a, b) { return n < a ? a : (n > b ? b : n); }

    function fmtTime(sec) {
        sec = Math.max(0, Math.floor(Number(sec) || 0));
        var h = Math.floor(sec / 3600);
        var m = Math.floor((sec % 3600) / 60);
        var s = sec % 60;
        var pad = function (n) { return (n < 10 ? "0" : "") + n; };
        return h ? h + ":" + pad(m) + ":" + pad(s) : m + ":" + pad(s);
    }

    function read(key, fallback) {
        try {
            var v = global.localStorage.getItem("yowat.player." + key);
            return v === null ? fallback : v;
        } catch (e) { return fallback; }
    }

    function write(key, val) {
        try { global.localStorage.setItem("yowat.player." + key, String(val)); } catch (e) { }
    }

    var TEMPLATE =
        '<button class="yp__big" type="button" aria-label="播放">' + ICON.play + '</button>' +
        '<div class="yp__spinner" aria-hidden="true"><span></span></div>' +
        '<div class="yp__hint" aria-hidden="true"></div>' +
        '<div class="yp__ctrl">' +
            '<div class="yp__bar" role="slider" tabindex="-1" aria-label="播放进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">' +
                '<div class="yp__rail"><div class="yp__buf"></div><div class="yp__played"></div></div>' +
                '<div class="yp__knob"></div>' +
                '<div class="yp__tip"><span>0:00</span></div>' +
            '</div>' +
            '<div class="yp__row">' +
                '<button class="yp__btn yp__toggle" type="button" aria-label="播放">' + ICON.play + '</button>' +
                '<span class="yp__time"><b>0:00</b><i>/</i><em>0:00</em></span>' +
                '<span class="yp__gap"></span>' +
                '<div class="yp__vol">' +
                    '<button class="yp__btn yp__mute" type="button" aria-label="静音">' + ICON.volHigh + '</button>' +
                    '<input class="yp__range" type="range" min="0" max="100" step="1" value="100" aria-label="音量">' +
                '</div>' +
                '<button class="yp__btn yp__text yp__speedBtn" type="button" aria-label="播放速度">1.0x</button>' +
                '<button class="yp__btn yp__text yp__qualityBtn" type="button" aria-label="清晰度">360p</button>' +
                '<button class="yp__btn yp__pip" type="button" aria-label="画中画">' + ICON.pip + '</button>' +
                '<button class="yp__btn yp__full" type="button" aria-label="全屏">' + ICON.expand + '</button>' +
            '</div>' +
        '</div>' +
        '<div class="yp__menu" hidden></div>';

    function create(box, opts) {
        opts = opts || {};

        var qualities = (opts.qualities || []).filter(function (q) { return q && q.url; });
        var video = document.createElement("video");
        video.playsInline = true;
        video.preload = "metadata";
        video.setAttribute("playsinline", "");
        video.setAttribute("webkit-playsinline", "");
        video.setAttribute("controlsList", "nodownload");
        if (opts.poster) video.poster = opts.poster;

        box.classList.add("yp");
        box.innerHTML = TEMPLATE;
        box.insertBefore(video, box.firstChild);
        box.tabIndex = 0;
        box.setAttribute("aria-label", opts.title ? opts.title + " 播放器" : "视频播放器");

        var el = {
            big: box.querySelector(".yp__big"),
            spinner: box.querySelector(".yp__spinner"),
            hint: box.querySelector(".yp__hint"),
            ctrl: box.querySelector(".yp__ctrl"),
            bar: box.querySelector(".yp__bar"),
            buf: box.querySelector(".yp__buf"),
            played: box.querySelector(".yp__played"),
            knob: box.querySelector(".yp__knob"),
            tip: box.querySelector(".yp__tip"),
            tipText: box.querySelector(".yp__tip span"),
            toggle: box.querySelector(".yp__toggle"),
            timeCur: box.querySelector(".yp__time b"),
            timeAll: box.querySelector(".yp__time em"),
            vol: box.querySelector(".yp__vol"),
            mute: box.querySelector(".yp__mute"),
            range: box.querySelector(".yp__range"),
            speedBtn: box.querySelector(".yp__speedBtn"),
            qualityBtn: box.querySelector(".yp__qualityBtn"),
            pip: box.querySelector(".yp__pip"),
            full: box.querySelector(".yp__full"),
            menu: box.querySelector(".yp__menu")
        };

        var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
        var duration = 0;
        var dragging = false;
        var menuKind = "";
        var hideTimer = 0;
        var hintTimer = 0;
        var clickTimer = 0;
        var pending = null;
        var quality = "";

        /* ---------- 音量 / 倍速：记住上次的选择 ---------- */
        var startVol = parseFloat(read("volume", "1"));
        if (!isFinite(startVol)) startVol = 1;
        video.volume = clamp(startVol, 0, 1);
        video.muted = video.volume === 0 || read("muted", "0") === "1";

        var startSpeed = parseFloat(read("speed", "1"));
        if (SPEEDS.indexOf(startSpeed) === -1) startSpeed = 1;
        video.playbackRate = startSpeed;

        /* ---------- 清晰度 ---------- */
        function findQuality(key) {
            for (var i = 0; i < qualities.length; i++) {
                if (qualities[i].key === key) return qualities[i];
            }
            return null;
        }

        function setQuality(key, soft) {
            var q = findQuality(key) || qualities[0];
            if (!q) return;

            var same = currentSrcIs(q.url);
            if (same && quality) { quality = q.key; syncQuality(); return; }

            var keepTime = soft && !video.paused;
            var at = soft ? video.currentTime : 0;

            quality = q.key;
            pending = { time: at, play: keepTime };
            video.src = q.url;
            video.load();

            syncQuality();
            showHint("清晰度 " + q.label, 1100);
            if (opts.onQualityChange) opts.onQualityChange(q.key);
        }

        function currentSrcIs(url) {
            var cur = video.currentSrc || video.src || "";
            if (!cur) return false;
            try { return new URL(cur, location.href).href === new URL(url, location.href).href; }
            catch (e) { return cur === url; }
        }

        function syncQuality() {
            var q = findQuality(quality);
            if (q) el.qualityBtn.textContent = q.label.replace(/\s*省流$/, "");
            el.qualityBtn.hidden = qualities.length < 2;
            el.qualityBtn.setAttribute("aria-label", "清晰度：" + (q ? q.label : "未知"));
        }

        /* ---------- 渲染 ---------- */
        function renderTime() {
            var now = video.currentTime || 0;
            el.timeCur.textContent = fmtTime(now);
            el.timeAll.textContent = fmtTime(duration);
            el.bar.setAttribute("aria-valuenow", duration ? Math.round(now / duration * 100) : 0);
        }

        function renderProgress() {
            var pct = duration ? clamp(video.currentTime / duration, 0, 1) * 100 : 0;
            el.played.style.width = pct + "%";
            el.knob.style.left = pct + "%";
            el.bar.setAttribute("aria-valuetext", fmtTime(video.currentTime) + " / " + fmtTime(duration));
        }

        function renderBuffer() {
            var pct = 0;
            try {
                var ranges = video.buffered;
                var now = video.currentTime;
                for (var i = 0; i < ranges.length; i++) {
                    if (ranges.start(i) - 0.3 <= now && now <= ranges.end(i)) {
                        pct = ranges.end(i);
                        break;
                    }
                    pct = Math.max(pct, ranges.end(i));
                }
            } catch (e) { /* buffered 还没准备好 */ }
            el.buf.style.width = duration ? clamp(pct / duration, 0, 1) * 100 + "%" : "0%";
        }

        function syncPlayIcon() {
            var icon = video.ended ? ICON.replay : (video.paused ? ICON.play : ICON.pause);
            el.toggle.innerHTML = icon;
            el.big.innerHTML = icon;
            el.toggle.setAttribute("aria-label", video.paused ? "播放" : "暂停");
            el.big.setAttribute("aria-label", video.ended ? "重新播放" : (video.paused ? "播放" : "暂停"));
            box.classList.toggle("is-playing", !video.paused && !video.ended);
            box.classList.toggle("is-ended", !!video.ended);
            /* 播放时大按钮是隐藏的，别让它还占着 Tab 焦点 */
            el.big.tabIndex = video.paused || video.ended ? 0 : -1;
        }

        function syncVolume() {
            var v = video.muted ? 0 : video.volume;
            el.range.value = String(Math.round(v * 100));
            el.range.style.setProperty("--p", (v * 100) + "%");
            el.mute.innerHTML = v === 0 ? ICON.volMute : (v < 0.5 ? ICON.volLow : ICON.volHigh);
            el.mute.setAttribute("aria-label", v === 0 ? "取消静音" : "静音");
        }

        function syncSpeed() {
            el.speedBtn.textContent = video.playbackRate.toFixed(2).replace(/0$/, "") + "x";
            el.speedBtn.classList.toggle("is-on", video.playbackRate !== 1);
        }

        function showHint(text, ms) {
            el.hint.textContent = text;
            el.hint.classList.add("is-on");
            clearTimeout(hintTimer);
            hintTimer = setTimeout(function () { el.hint.classList.remove("is-on"); }, ms || 700);
        }

        /* ---------- 控件显隐 ---------- */
        function wake() {
            box.classList.remove("is-idle");
            clearTimeout(hideTimer);
            if (video.paused || video.ended || dragging || menuKind) return;
            hideTimer = setTimeout(function () { box.classList.add("is-idle"); }, 2600);
        }

        function sleep() {
            if (video.paused || video.ended || dragging || menuKind) return;
            box.classList.add("is-idle");
            closeMenu();
        }

        box.addEventListener("pointermove", wake);
        box.addEventListener("pointerleave", sleep);

        /* ---------- 播放控制 ---------- */
        function play() {
            var p = video.play();
            if (p && p.catch) p.catch(function () { /* 用户没手势 / 被中断，忽略 */ });
        }

        function pause() { video.pause(); }

        function toggle() {
            if (video.paused || video.ended) play();
            else pause();
        }

        function seekBy(delta) {
            if (!duration) return;
            video.currentTime = clamp(video.currentTime + delta, 0, duration);
            renderProgress();
            renderTime();
            showHint((delta > 0 ? "快进 " : "后退 ") + Math.abs(delta) + " 秒");
        }

        el.toggle.addEventListener("click", function (e) { e.stopPropagation(); toggle(); });
        el.big.addEventListener("click", function (e) { e.stopPropagation(); toggle(); });

        /* 单击播放/暂停，双击全屏 —— 单双击要分开，所以单击延后一点 */
        box.addEventListener("click", function (e) {
            if (e.target.closest(".yp__ctrl") || e.target.closest(".yp__menu")) return;
            if (e.target.closest(".yp__big")) return;

            box.focus({ preventScroll: true });
            clearTimeout(clickTimer);
            clickTimer = setTimeout(toggle, 190);
        });

        box.addEventListener("dblclick", function (e) {
            if (e.target.closest(".yp__ctrl") || e.target.closest(".yp__menu")) return;
            clearTimeout(clickTimer);
            toggleFullscreen();
        });

        /* ---------- 时间 / 缓冲 ---------- */
        function on(evt, fn) { video.addEventListener(evt, fn); }

        on("loadedmetadata", function () {
            duration = isFinite(video.duration) ? video.duration : 0;
            if (pending) {
                var p = pending;
                pending = null;
                if (p.time > 0 && p.time < duration - 0.4) {
                    try { video.currentTime = p.time; } catch (e) { }
                }
                if (p.play) play();
            }
            renderTime();
            renderProgress();
            renderBuffer();
            syncPlayIcon();
        });

        on("durationchange", function () {
            duration = isFinite(video.duration) ? video.duration : 0;
            renderTime();
        });

        on("timeupdate", function () {
            renderProgress();
            renderTime();
        });

        on("progress", renderBuffer);
        on("seeking", renderBuffer);
        on("seeked", function () { el.spinner.classList.remove("is-on"); });

        on("play", function () { wake(); syncPlayIcon(); });
        on("pause", function () { wake(); syncPlayIcon(); });
        on("playing", function () { el.spinner.classList.remove("is-on"); syncPlayIcon(); wake(); });
        on("waiting", function () { el.spinner.classList.add("is-on"); });
        on("canplay", function () { el.spinner.classList.remove("is-on"); });
        on("ended", function () { syncPlayIcon(); wake(); });
        on("ratechange", syncSpeed);
        on("volumechange", syncVolume);

        on("error", function () {
            el.spinner.classList.remove("is-on");
            if (opts.onError) opts.onError(quality);
        });

        /* ---------- 进度条：点击 / 拖拽 / 悬停预览 ---------- */
        function ratioOf(e) {
            var r = el.bar.getBoundingClientRect();
            return clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1);
        }

        function seekTo(ratio) {
            if (!duration) return;
            video.currentTime = ratio * duration;
        }

        el.bar.addEventListener("pointerdown", function (e) {
            if (!duration) return;
            e.preventDefault();
            dragging = true;
            box.classList.add("is-scrubbing");
            try { el.bar.setPointerCapture(e.pointerId); } catch (err) { }
            seekTo(ratioOf(e));
            renderProgress();
            renderTime();
        });

        el.bar.addEventListener("pointermove", function (e) {
            var ratio = ratioOf(e);
            var t = duration * ratio;
            el.tipText.textContent = fmtTime(t);
            el.tip.style.left = (ratio * 100) + "%";
            el.tip.classList.add("is-on");
            if (dragging) {
                seekTo(ratio);
                renderProgress();
                renderTime();
            }
        });

        el.bar.addEventListener("pointerleave", function () {
            el.tip.classList.remove("is-on");
        });

        function endDrag(e) {
            if (!dragging) return;
            dragging = false;
            box.classList.remove("is-scrubbing");
            try { el.bar.releasePointerCapture(e.pointerId); } catch (err) { }
            wake();
        }

        el.bar.addEventListener("pointerup", endDrag);
        el.bar.addEventListener("pointercancel", endDrag);

        /* ---------- 音量 ---------- */
        function setVolume(v) {
            v = clamp(v, 0, 1);
            video.volume = v;
            video.muted = v === 0;
            write("volume", v.toFixed(2));
            write("muted", video.muted ? "1" : "0");
            if (v > 0) showHint("音量 " + Math.round(v * 100) + "%");
        }

        el.range.addEventListener("input", function () {
            setVolume(Number(el.range.value) / 100);
            syncVolume();
        });

        var lastVol = video.volume > 0 ? video.volume : 0.6;

        el.mute.addEventListener("click", function () {
            if (video.muted || video.volume === 0) {
                video.muted = false;
                if (video.volume === 0) video.volume = lastVol;
                write("muted", "0");
                showHint("取消静音");
            } else {
                lastVol = video.volume;
                video.muted = true;
                write("muted", "1");
                showHint("已静音");
            }
            syncVolume();
        });

        /* ---------- 倍速 / 清晰度菜单 ---------- */
        function closeMenu() {
            menuKind = "";
            el.menu.hidden = true;
            el.speedBtn.classList.remove("is-open");
            el.qualityBtn.classList.remove("is-open");
        }

        function openMenu(kind, anchor) {
            if (menuKind === kind) { closeMenu(); return; }

            var html = "";
            if (kind === "speed") {
                html = '<div class="yp__menu-title">播放速度</div>';
                SPEEDS.forEach(function (s) {
                    var on = Math.abs(s - video.playbackRate) < 0.01;
                    html += '<button class="yp__menu-item' + (on ? " is-on" : "") + '" type="button" data-speed="' + s + '">' +
                        '<span>' + (s === 1 ? "正常（1x）" : s + "x") + '</span><i class="yp__tick">' + ICON.check + '</i></button>';
                });
            } else {
                html = '<div class="yp__menu-title">清晰度</div>';
                qualities.forEach(function (q) {
                    var on = q.key === quality;
                    html += '<button class="yp__menu-item' + (on ? " is-on" : "") + '" type="button" data-quality="' + q.key + '">' +
                        '<span>' + q.label + '</span><i class="yp__tick">' + ICON.check + '</i></button>';
                });
            }

            el.menu.innerHTML = html;
            el.menu.hidden = false;
            menuKind = kind;
            anchor.classList.add("is-open");

            /* 贴着按钮的上方弹出，靠右对齐 */
            var br = box.getBoundingClientRect();
            var ar = anchor.getBoundingClientRect();
            el.menu.style.right = Math.max(6, br.right - ar.right) + "px";
            el.menu.style.bottom = Math.max(6, br.bottom - ar.top + 8) + "px";

            wake();
        }

        el.menu.addEventListener("click", function (e) {
            var item = e.target.closest("[data-speed],[data-quality]");
            if (!item) return;

            if (item.hasAttribute("data-speed")) {
                video.playbackRate = Number(item.getAttribute("data-speed"));
                write("speed", video.playbackRate);
                showHint("倍速 " + video.playbackRate + "x");
            } else {
                setQuality(item.getAttribute("data-quality"), true);
            }
            closeMenu();
        });

        el.speedBtn.addEventListener("click", function (e) { e.stopPropagation(); openMenu("speed", el.speedBtn); });
        el.qualityBtn.addEventListener("click", function (e) { e.stopPropagation(); openMenu("quality", el.qualityBtn); });

        function onDocClick(e) {
            if (!menuKind) return;
            if (e.target.closest(".yp__menu") || e.target.closest(".yp__speedBtn") || e.target.closest(".yp__qualityBtn")) return;
            closeMenu();
        }

        document.addEventListener("click", onDocClick);

        /* ---------- 全屏 / 画中画 ---------- */
        function isFull() {
            return !!(document.fullscreenElement || document.webkitFullscreenElement);
        }

        function toggleFullscreen() {
            if (isFull()) {
                (document.exitFullscreen || document.webkitExitFullscreen || function () { }).call(document);
                return;
            }
            if (box.requestFullscreen) {
                box.requestFullscreen().catch(function () { });
            } else if (box.webkitRequestFullscreen) {
                box.webkitRequestFullscreen();
            } else if (video.webkitEnterFullscreen) {
                video.webkitEnterFullscreen();      /* iOS Safari 只认这个 */
            } else if (video.webkitSupportsFullscreen) {
                video.webkitEnterFullscreen();
            }
        }

        el.full.addEventListener("click", function (e) { e.stopPropagation(); toggleFullscreen(); });

        function syncFullIcon() {
            el.full.innerHTML = isFull() ? ICON.shrink : ICON.expand;
            el.full.setAttribute("aria-label", isFull() ? "退出全屏" : "全屏");
        }

        function onFsChange() { syncFullIcon(); }

        document.addEventListener("fullscreenchange", onFsChange);
        document.addEventListener("webkitfullscreenchange", onFsChange);

        if (document.pictureInPictureEnabled && video.requestPictureInPicture) {
            el.pip.addEventListener("click", function (e) {
                e.stopPropagation();
                if (document.pictureInPictureElement) {
                    document.exitPictureInPicture().catch(function () { });
                } else {
                    video.requestPictureInPicture().catch(function () {
                        showHint("这个浏览器现在不让开画中画");
                    });
                }
            });
        } else {
            el.pip.hidden = true;
        }

        /* ---------- 快捷键（播放器获得焦点时才接管，避免抢页面滚动） ---------- */
        box.addEventListener("keydown", function (e) {
            if (e.ctrlKey || e.metaKey || e.altKey) return;

            var k = e.key;
            var handled = true;

            if (k === " " || k === "k" || k === "K") {
                toggle();
            } else if (k === "ArrowLeft") {
                seekBy(-5);
            } else if (k === "ArrowRight") {
                seekBy(5);
            } else if (k === "ArrowUp") {
                setVolume((video.muted ? 0 : video.volume) + 0.05);
                if (video.muted) video.muted = false;
                syncVolume();
                wake();
            } else if (k === "ArrowDown") {
                setVolume((video.muted ? 0 : video.volume) - 0.05);
                syncVolume();
                wake();
            } else if (k === "m" || k === "M") {
                el.mute.click();
            } else if (k === "f" || k === "F") {
                toggleFullscreen();
            } else if (k === "Escape") {
                closeMenu();
            } else if (/^[0-9]$/.test(k) && duration) {
                video.currentTime = duration * Number(k) / 10;
                showHint(Number(k) * 10 + "%");
            } else {
                handled = false;
            }

            if (handled) {
                e.preventDefault();
                wake();
            }
        });

        /* ---------- 启动 ---------- */
        var wanted = opts.quality || read("quality", "");
        var first = findQuality(wanted) || qualities[0];
        if (first) {
            quality = first.key;
            video.src = first.url;
            syncQuality();
        }

        syncVolume();
        syncSpeed();
        syncPlayIcon();
        syncFullIcon();
        renderTime();
        wake();

        function clockOff() {
            clearTimeout(hideTimer);
            clearTimeout(hintTimer);
            clearTimeout(clickTimer);
        }

        return {
            video: video,
            el: box,
            play: play,
            pause: pause,
            toggle: toggle,
            seek: function (sec) { if (duration) video.currentTime = clamp(sec, 0, duration); },
            setQuality: setQuality,
            getQuality: function () { return quality; },
            setVolume: function (v) { setVolume(v); syncVolume(); },
            fullscreen: toggleFullscreen,
            destroy: function () {
                clockOff();
                document.removeEventListener("click", onDocClick);
                document.removeEventListener("fullscreenchange", onFsChange);
                document.removeEventListener("webkitfullscreenchange", onFsChange);
                if (isFull() && box.contains(document.fullscreenElement)) {
                    (document.exitFullscreen || function () { }).call(document);
                }
                video.pause();
                video.removeAttribute("src");
                video.load();
                box.innerHTML = "";
                box.className = box.className.replace(/\byp\b/g, "").replace(/\s+/g, " ").trim();
            }
        };
    }

    global.YowatPlayer = { create: create, fmtTime: fmtTime };
})(window);
