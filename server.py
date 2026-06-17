#!/usr/bin/env python3
"""
作业打卡 - 统一服务器
功能：静态文件 + 百度网盘API代理 + OAuth认证 + 访问密码
"""
import http.server
import json
import os
import sys
import urllib.parse
import urllib.request
import ssl
import time
import secrets
import hashlib

# ====== 配置 ======
BAIDU_API_KEY = "z8CsOtTxR42ly8O5gOB44hTfGTncrYJj"
BAIDU_SECRET_KEY = "9hk48DTbF1GYw22O1k31S5IPBwvfK6Dn"
PORT = int(os.environ.get('PORT', 8080))

# 访问密码（修改为你自己的密码）
ACCESS_PASSWORD = "homework2024"

# 回调地址：会自动根据访问域名设置，也可手动指定
REDIRECT_URI = os.environ.get('BAIDU_REDIRECT_URI', '')

# ====== 全局状态 ======
access_token = None
refresh_token = None
token_expire_time = 0

# 会话管理：{ token: { ip, created } }
sessions = {}
SESSION_EXPIRE = 86400 * 7  # 7天

ssl_ctx = ssl.create_default_context()
ssl_ctx.check_hostname = False
ssl_ctx.verify_mode = ssl.CERT_NONE

# 静态文件目录
STATIC_DIR = os.path.dirname(os.path.abspath(__file__))


def baidu_request(url, data=None, method='GET'):
    headers = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'}
    if access_token:
        sep = '&' if '?' in url else '?'
        url = f"{url}{sep}access_token={access_token}"
    if data:
        data = urllib.parse.urlencode(data).encode('utf-8')
        headers['Content-Type'] = 'application/x-www-form-urlencoded'
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, context=ssl_ctx, timeout=30) as resp:
            return json.loads(resp.read().decode('utf-8'))
    except Exception as e:
        return {"error": str(e)}


def exchange_token(code, redirect_uri=None):
    """用授权码换取 access_token"""
    global access_token, refresh_token, token_expire_time

    # 使用传入的redirect_uri，或默认值
    if not redirect_uri:
        redirect_uri = REDIRECT_URI or f"http://127.0.0.1:{PORT}/callback"

    url = "https://openapi.baidu.com/oauth/2.0/token"
    data = {
        "grant_type": "authorization_code",
        "code": code,
        "client_id": BAIDU_API_KEY,
        "client_secret": BAIDU_SECRET_KEY,
        "redirect_uri": redirect_uri
    }
    result = baidu_request(url, data=data, method='POST')
    if "access_token" in result:
        access_token = result["access_token"]
        refresh_token = result.get("refresh_token")
        token_expire_time = time.time() + result.get("expires_in", 2592000)
        return True
    print(f"[ERROR] Token exchange failed: {result}")
    return False


class AppHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=STATIC_DIR, **kwargs)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        # ===== 登录验证 API（不需要认证） =====
        if path == '/api/login':
            password = query.get('pwd', [''])[0]
            client_ip = self.client_address[0]
            if password == ACCESS_PASSWORD:
                token = secrets.token_hex(32)
                sessions[token] = {"ip": client_ip, "created": time.time()}
                self.send_json({"ok": True, "token": token, "expires": SESSION_EXPIRE})
            else:
                self.send_json({"ok": False, "error": "密码错误"}, 401)
            return

        if path == '/api/check_session':
            token = self.get_session_token(query)
            if self.validate_session(token):
                self.send_json({"ok": True})
            else:
                self.send_json({"ok": False}, 401)
            return

        # ===== 验证登录状态 =====
        token = self.get_session_token(query)
        if not self.validate_session(token):
            # 静态文件也需要认证
            if path == '/' or path.endswith('.html') or path.endswith('.js') or path.endswith('.css'):
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.end_headers()
                self.wfile.write(self.get_login_page().encode('utf-8'))
                return
            self.send_json({"error": "未登录，请先输入密码"}, 401)
            return

        # ===== 百度网盘 API =====
        if path == '/callback':
            code = query.get('code', [None])[0]
            if code:
                # 从请求构建正确的redirect_uri
                scheme = 'https' if self.headers.get('X-Forwarded-Proto') == 'https' else 'http'
                host = self.headers.get('Host', f'127.0.0.1:{PORT}')
                callback_redirect_uri = f"{scheme}://{host}/callback"
                
                if exchange_token(code, callback_redirect_uri):
                    self.send_response(302)
                    self.send_header('Location', '/')
                    self.end_headers()
                else:
                    self.send_html('<h2>授权失败</h2><p>Token换取失败，请重试</p>')
            else:
                self.send_html('<h2>授权失败</h2><p>未收到授权码</p>')
            return

        if path == '/api/status':
            self.send_json({
                "logged_in": access_token is not None,
                "token_valid": time.time() < token_expire_time if access_token else False
            })
            return

        if path == '/api/userinfo':
            if not access_token:
                self.send_json({"error": "未登录"}, 401)
                return
            self.send_json(baidu_request("https://pan.baidu.com/rest/2.0/xpan/nas?method=uinfo"))
            return

        if path == '/api/search':
            keyword = query.get('key', [''])[0]
            page = query.get('page', ['1'])[0]
            num = query.get('num', ['20'])[0]
            if not keyword:
                self.send_json({"error": "请输入搜索关键词"}, 400)
                return
            if not access_token:
                self.send_json({"error": "未登录"}, 401)
                return
            url = f"https://pan.baidu.com/rest/2.0/xpan/file?method=search&key={urllib.parse.quote(keyword)}&page={page}&num={num}&dir=/"
            self.send_json(baidu_request(url))
            return

        if path == '/api/list':
            dir_path = query.get('dir', ['/'])[0]
            page = query.get('page', ['1'])[0]
            num = query.get('num', ['100'])[0]
            if not access_token:
                self.send_json({"error": "未登录"}, 401)
                return
            url = f"https://pan.baidu.com/rest/2.0/xpan/file?method=list&dir={urllib.parse.quote(dir_path)}&page={page}&num={num}"
            self.send_json(baidu_request(url))
            return

        if path == '/api/list_all':
            dir_path = query.get('dir', ['/'])[0]
            if not access_token:
                self.send_json({"error": "未登录"}, 401)
                return
            all_files = []
            self._list_recursive(dir_path, all_files)
            self.send_json({"list": all_files, "count": len(all_files)})
            return

        if path == '/api/download':
            fsids = query.get('fsid', [''])[0]
            if not fsids:
                self.send_json({"error": "缺少文件ID"}, 400)
                return
            if not access_token:
                self.send_json({"error": "未登录"}, 401)
                return
            url = f"https://pan.baidu.com/rest/2.0/xpan/multimedia?method=filemetas&fsids=[{fsids}]&dlink=1"
            result = baidu_request(url)
            if "list" in result and len(result["list"]) > 0:
                dlink = result["list"][0].get("dlink", "")
                if dlink:
                    result["download_url"] = dlink
            self.send_json(result)
            return

        if path == '/api/proxy_download':
            url = query.get('url', [''])[0]
            filename = query.get('filename', ['file'])[0]
            if not url:
                self.send_json({"error": "缺少下载URL"}, 400)
                return
            try:
                headers = {'User-Agent': 'Mozilla/5.0'}
                if access_token:
                    sep = '&' if '?' in url else '?'
                    url = f"{url}{sep}access_token={access_token}"
                req = urllib.request.Request(url, headers=headers)
                with urllib.request.urlopen(req, context=ssl_ctx, timeout=120) as resp:
                    data = resp.read()
                    self.send_response(200)
                    ct = resp.headers.get('Content-Type', 'application/octet-stream')
                    self.send_header('Content-Type', ct)
                    self.send_header('Content-Disposition', f'attachment; filename="{urllib.parse.quote(filename)}"')
                    self.send_header('Content-Length', str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
            except Exception as e:
                self.send_json({"error": str(e)}, 500)
            return

        # 默认：静态文件
        super().do_GET()

    def do_POST(self):
        content_length = int(self.headers.get('Content-Length', 0))
        body = self.rfile.read(content_length) if content_length > 0 else b''
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == '/api/batch_download':
            try:
                data = json.loads(body) if body else {}
                fsids = data.get('fsids', [])
                if not fsids:
                    self.send_json({"error": "缺少文件ID列表"}, 400)
                    return
                if not access_token:
                    self.send_json({"error": "未登录"}, 401)
                    return
                fsids_str = json.dumps(fsids)
                url = f"https://pan.baidu.com/rest/2.0/xpan/multimedia?method=filemetas&fsids={urllib.parse.quote(fsids_str)}&dlink=1"
                self.send_json(baidu_request(url))
            except Exception as e:
                self.send_json({"error": str(e)}, 500)
            return

        self.send_json({"error": "未知接口"}, 404)

    def send_json(self, data, status=200):
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode('utf-8'))

    def send_html(self, html, status=200):
        self.send_response(status)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.end_headers()
        self.wfile.write(html.encode('utf-8'))

    def get_session_token(self, query):
        """从请求中获取session token"""
        # 先从查询参数获取
        token = query.get('token', [None])[0]
        if token:
            return token
        # 再从Cookie获取
        cookie = self.headers.get('Cookie', '')
        for part in cookie.split(';'):
            if 'session_token=' in part:
                return part.split('=', 1)[1].strip()
        return None

    def validate_session(self, token):
        """验证session是否有效"""
        if not token or token not in sessions:
            return False
        session = sessions[token]
        # 检查过期
        if time.time() - session["created"] > SESSION_EXPIRE:
            del sessions[token]
            return False
        # 检查IP（可选，更安全但可能换IP失效）
        # if session["ip"] != self.client_address[0]:
        #     return False
        return True

    def get_login_page(self):
        """返回登录页面"""
        return '''<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>作业打卡 - 登录</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: -apple-system, sans-serif; background: #f5f5f7; display: flex; justify-content: center; align-items: center; min-height: 100vh; }
        .login-card { background: #fff; border-radius: 20px; padding: 40px 30px; width: 340px; box-shadow: 0 4px 20px rgba(0,0,0,0.08); text-align: center; }
        .icon { font-size: 60px; margin-bottom: 16px; }
        h2 { font-size: 22px; margin-bottom: 8px; }
        .subtitle { color: #86868b; font-size: 14px; margin-bottom: 24px; }
        input { width: 100%; padding: 14px 16px; border: 1.5px solid #d2d2d7; border-radius: 12px; font-size: 16px; margin-bottom: 16px; outline: none; text-align: center; }
        input:focus { border-color: #007aff; }
        .btn { width: 100%; padding: 14px; background: #007aff; color: #fff; border: none; border-radius: 12px; font-size: 16px; font-weight: 500; cursor: pointer; }
        .btn:hover { background: #0066d6; }
        .error { color: #ff3b30; font-size: 13px; margin-top: 8px; display: none; }
    </style>
</head>
<body>
    <div class="login-card">
        <div class="icon"> </div>
        <h2>作业打卡</h2>
        <p class="subtitle">请输入访问密码</p>
        <input type="password" id="pwd" placeholder="密码" onkeydown="if(event.key==='Enter')doLogin()">
        <button class="btn" onclick="doLogin()">进入</button>
        <div class="error" id="error"></div>
    </div>
    <script>
    async function doLogin() {
        const pwd = document.getElementById('pwd').value;
        if (!pwd) { document.getElementById('error').textContent = '请输入密码'; document.getElementById('error').style.display = 'block'; return; }
        try {
            const resp = await fetch('/api/login?pwd=' + encodeURIComponent(pwd));
            const data = await resp.json();
            if (data.ok) {
                localStorage.setItem('session_token', data.token);
                document.cookie = 'session_token=' + data.token + '; path=/; max-age=' + data.expires;
                location.reload();
            } else {
                document.getElementById('error').textContent = data.error || '密码错误';
                document.getElementById('error').style.display = 'block';
            }
        } catch (e) {
            document.getElementById('error').textContent = '连接失败';
            document.getElementById('error').style.display = 'block';
        }
    }
    </script>
</body>
</html>'''

    def _list_recursive(self, dir_path, result, depth=0):
        """递归列出目录下所有文件"""
        if depth > 10:
            return
        page = 1
        while True:
            url = f"https://pan.baidu.com/rest/2.0/xpan/file?method=list&dir={urllib.parse.quote(dir_path)}&page={page}&num=100"
            resp = baidu_request(url)
            if "list" not in resp:
                break
            for item in resp["list"]:
                item["_dir"] = dir_path
                result.append(item)
                if item.get("isdir") == 1:
                    self._list_recursive(item["path"], result, depth + 1)
            if len(resp["list"]) < 100:
                break
            page += 1

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

    def log_message(self, format, *args):
        if '/api/' in (args[0] if args else '') or '/callback' in (args[0] if args else ''):
            print(f"[API] {args[0]}")


def main():
    global REDIRECT_URI

    # 如果没设置回调地址，用默认的
    if not REDIRECT_URI:
        REDIRECT_URI = f"http://127.0.0.1:{PORT}/callback"

    print(f"""
╔═══════════════════════════════════════════════╗
║         作业打卡 - 统一服务器                  ║
╠═══════════════════════════════════════════════╣
║  本地访问:  http://localhost:{PORT}              ║
║  回调地址:  {REDIRECT_URI}
╠═══════════════════════════════════════════════╣
║  如需公网访问(iPad)，请另外启动 cloudflared:    ║
║  cloudflared tunnel --url http://localhost:{PORT} ║
╚═══════════════════════════════════════════════╝
""")

    server = http.server.HTTPServer(('0.0.0.0', PORT), AppHandler)
    print(f"服务器启动: http://localhost:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n服务器已停止")
        server.server_close()


if __name__ == '__main__':
    main()
