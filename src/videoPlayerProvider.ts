import * as vscode from 'vscode';
import * as path from 'path';
import * as crypto from 'crypto';

// Formats that VS Code's Electron can play natively via <video>
const NATIVE_FORMATS = new Set(['mp4', 'mov']);
// Formats that ogv.js can decode via WASM
const OGV_FORMATS = new Set(['webm', 'ogg', 'ogv']);

export class VideoPlayerProvider implements vscode.CustomReadonlyEditorProvider {
  private static readonly viewType = 'videoPreviewXD.videoPlayer';

  public static register(context: vscode.ExtensionContext): vscode.Disposable {
    const provider = new VideoPlayerProvider(context);
    return vscode.window.registerCustomEditorProvider(
      VideoPlayerProvider.viewType,
      provider,
      {
        webviewOptions: {
          retainContextWhenHidden: true,
        }
      }
    );
  }

  constructor(private readonly context: vscode.ExtensionContext) { }

  public async openCustomDocument(
    uri: vscode.Uri,
    _openContext: vscode.CustomDocumentOpenContext,
    _token: vscode.CancellationToken
  ): Promise<vscode.CustomDocument> {
    return { uri, dispose: () => { } };
  }

  public async resolveCustomEditor(
    document: vscode.CustomDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken
  ): Promise<void> {
    const ext = path.extname(document.uri.fsPath).toLowerCase().slice(1);
    const mediaRoot = vscode.Uri.joinPath(this.context.extensionUri, 'media');

    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.file(path.dirname(document.uri.fsPath)),
        mediaRoot,
      ]
    };

    if (OGV_FORMATS.has(ext)) {
      webviewPanel.webview.html = this.getOgvPlayerHtml(webviewPanel.webview, document.uri, mediaRoot);
    } else if (NATIVE_FORMATS.has(ext)) {
      webviewPanel.webview.html = this.getVideoJsHtml(webviewPanel.webview, document.uri, ext, mediaRoot);
    } else {
      webviewPanel.webview.html = this.getUnsupportedHtml(ext);
    }
  }

  /**
   * ogv.js player for WebM/Ogg — decodes VP8/VP9/Opus/Vorbis via WASM
   */
  private getOgvPlayerHtml(webview: vscode.Webview, uri: vscode.Uri, mediaRoot: vscode.Uri): string {
    const videoSrc = webview.asWebviewUri(uri);
    const fileName = path.basename(uri.fsPath);
    const nonce = crypto.randomBytes(16).toString('base64');
    const ogvRoot = vscode.Uri.joinPath(mediaRoot, 'ogv');
    const ogvJs = webview.asWebviewUri(vscode.Uri.joinPath(ogvRoot, 'ogv.js'));
    const ogvBase = webview.asWebviewUri(ogvRoot);

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy"
    content="default-src 'none';
      script-src 'nonce-${nonce}' ${webview.cspSource} 'wasm-unsafe-eval';
      worker-src ${webview.cspSource} blob:;
      media-src ${webview.cspSource} blob:;
      style-src 'unsafe-inline';
      img-src ${webview.cspSource} data: blob:;
      connect-src ${webview.cspSource};">
  <title>${fileName}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body, html {
      width: 100%; height: 100%;
      background: var(--vscode-editor-background, #1e1e1e);
      color: var(--vscode-foreground, #ccc);
      font-family: var(--vscode-font-family, sans-serif);
      overflow: hidden;
    }
    #container {
      width: 100%; height: 100%;
      display: flex; flex-direction: column;
    }
    #player-area {
      flex: 1; display: flex; justify-content: center; align-items: center;
      overflow: hidden; position: relative; cursor: pointer;
    }
    #player-area canvas {
      max-width: 100%; max-height: 100%; object-fit: contain;
    }
    #controls {
      display: flex; align-items: center; gap: 8px;
      padding: 8px 12px;
      background: var(--vscode-editorWidget-background, #252526);
      border-top: 1px solid var(--vscode-editorWidget-border, #454545);
      font-size: 12px;
    }
    button {
      background: none; border: none; color: inherit; cursor: pointer;
      font-size: 16px; padding: 2px 4px; min-width: 28px; text-align: center;
    }
    button:hover { opacity: 0.8; }
    #seek {
      flex: 1; height: 4px; cursor: pointer;
      accent-color: var(--vscode-progressBar-background, #0e70c0);
    }
    #time { min-width: 90px; text-align: center; font-variant-numeric: tabular-nums; }
    select {
      background: var(--vscode-dropdown-background, #3c3c3c);
      color: var(--vscode-dropdown-foreground, #ccc);
      border: 1px solid var(--vscode-dropdown-border, #454545);
      border-radius: 3px; padding: 2px 4px; font-size: 11px;
    }
    #loading {
      position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
      font-size: 14px; opacity: 0.7;
    }
  </style>
</head>
<body>
  <div id="container">
    <div id="player-area">
      <div id="loading">Loading...</div>
    </div>
    <div id="controls">
      <button id="play-btn" title="Play/Pause">\u25B6</button>
      <input type="range" id="seek" min="0" max="1000" value="0">
      <span id="time">0:00 / 0:00</span>
      <button id="mute-btn" title="Mute/Unmute">\uD83D\uDD0A</button>
      <select id="rate" title="Playback speed">
        <option value="0.5">0.5x</option>
        <option value="1" selected>1x</option>
        <option value="1.5">1.5x</option>
        <option value="2">2x</option>
      </select>
    </div>
  </div>

  <script nonce="${nonce}" src="${ogvJs}"></script>
  <script nonce="${nonce}">
    (function() {
      OGVLoader.base = '${ogvBase}';

      var player = new OGVPlayer();
      player.src = '${videoSrc}';
      player.muted = true;

      var area = document.getElementById('player-area');
      var loading = document.getElementById('loading');
      area.insertBefore(player, loading);

      var playBtn = document.getElementById('play-btn');
      var seek = document.getElementById('seek');
      var timeEl = document.getElementById('time');
      var muteBtn = document.getElementById('mute-btn');
      var rateEl = document.getElementById('rate');
      var seeking = false;

      function fmt(s) {
        if (!isFinite(s)) return '0:00';
        var m = Math.floor(s / 60);
        var sec = Math.floor(s % 60);
        return m + ':' + (sec < 10 ? '0' : '') + sec;
      }

      player.addEventListener('loadedmetadata', function() {
        loading.style.display = 'none';
        player.play();
      });

      player.addEventListener('timeupdate', function() {
        if (!seeking && player.duration) {
          seek.value = String((player.currentTime / player.duration) * 1000);
          timeEl.textContent = fmt(player.currentTime) + ' / ' + fmt(player.duration);
        }
      });

      player.addEventListener('play', function() { playBtn.textContent = '\u23F8'; });
      player.addEventListener('pause', function() { playBtn.textContent = '\u25B6'; });
      player.addEventListener('ended', function() { playBtn.textContent = '\u25B6'; });

      player.addEventListener('error', function() {
        loading.textContent = 'Failed to load video';
      });

      playBtn.addEventListener('click', function() {
        player.paused ? player.play() : player.pause();
      });

      area.addEventListener('click', function(e) {
        if (e.target === area || e.target === player || e.target.tagName === 'CANVAS') {
          player.paused ? player.play() : player.pause();
        }
      });

      seek.addEventListener('input', function() {
        seeking = true;
        if (player.duration) {
          player.currentTime = (seek.value / 1000) * player.duration;
        }
      });
      seek.addEventListener('change', function() { seeking = false; });

      muteBtn.addEventListener('click', function() {
        player.muted = !player.muted;
        muteBtn.textContent = player.muted ? '\uD83D\uDD08' : '\uD83D\uDD0A';
      });

      rateEl.addEventListener('change', function() {
        player.playbackRate = parseFloat(rateEl.value);
      });
    })();
  </script>
</body>
</html>`;
  }

  /**
   * Video.js player for natively-supported formats (MP4, MOV)
   */
  private getVideoJsHtml(webview: vscode.Webview, uri: vscode.Uri, ext: string, mediaRoot: vscode.Uri): string {
    const videoSrc = webview.asWebviewUri(uri);
    const fileName = path.basename(uri.fsPath);
    const mimeMap: Record<string, string> = { mp4: 'video/mp4', mov: 'video/mp4' };
    const mimeType = mimeMap[ext] ?? 'video/mp4';
    const nonce = crypto.randomBytes(16).toString('base64');
    const vjsJs = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'video.min.js'));
    const vjsCss = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'video-js.min.css'));

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy"
    content="default-src 'none';
      media-src ${webview.cspSource} blob:;
      style-src ${webview.cspSource} 'unsafe-inline';
      script-src 'nonce-${nonce}';
      font-src data:;
      img-src ${webview.cspSource} data: blob:;">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${fileName}</title>
  <link rel="stylesheet" href="${vjsCss}">
  <style>
    body, html {
      margin: 0; padding: 0; width: 100%; height: 100%;
      display: flex; justify-content: center; align-items: center;
      background: var(--vscode-editor-background);
      overflow: hidden;
    }
    .video-js { width: 100vw; height: 100vh; }
    .vjs-error-display .vjs-modal-dialog-content { font-size: 12px; }
  </style>
</head>
<body>
  <video id="player" class="video-js vjs-default-skin vjs-big-play-centered" controls preload="auto" autoplay muted>
    <source src="${videoSrc}" type="${mimeType}">
  </video>
  <script nonce="${nonce}" src="${vjsJs}"></script>
  <script nonce="${nonce}">
    videojs('player', {
      fluid: false,
      fill: true,
      playbackRates: [0.5, 1, 1.5, 2],
      errorDisplay: true,
    });
  </script>
</body>
</html>`;
  }

  private getUnsupportedHtml(ext: string): string {
    return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"></head>
<body style="color: var(--vscode-foreground); font-family: var(--vscode-font-family); display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0;">
  <div style="text-align: center; max-width: 500px;">
    <h2>Unsupported format: .${ext}</h2>
    <p>This extension supports .mp4, .mov, .webm, and .ogg files.</p>
  </div>
</body>
</html>`;
  }
}
