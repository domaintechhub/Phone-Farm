use std::env;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::thread;
use std::time::Duration;

const FALLBACK_HTML: &str = include_str!("../index.html");

fn load_index_html() -> String {
    let manifest_index = Path::new(env!("CARGO_MANIFEST_DIR")).join("index.html");
    if manifest_index.exists() {
        if let Ok(content) = fs::read_to_string(&manifest_index) {
            return content;
        }
    }
    FALLBACK_HTML.to_string()
}

fn write_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    is_head: bool,
) {
    let header = format!(
        "HTTP/1.1 {status}\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {}\r\n\
         X-Content-Type-Options: nosniff\r\n\
         Cache-Control: no-cache\r\n\
         Connection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    if !is_head {
        let _ = stream.write_all(body);
    }
    let _ = stream.flush();
}

fn handle_client(mut stream: TcpStream) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));

    let mut buffer = [0u8; 4096];
    let bytes_read = match stream.read(&mut buffer) {
        Ok(0) | Err(_) => return,
        Ok(n) => n,
    };

    let request = String::from_utf8_lossy(&buffer[..bytes_read]);
    let request_line = match request.lines().next() {
        Some(line) => line,
        None => return,
    };

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let raw_target = parts.next().unwrap_or("/");
    let path = raw_target.split('?').next().unwrap_or("/");

    if method != "GET" && method != "HEAD" {
        write_response(
            &mut stream,
            "405 Method Not Allowed",
            "text/plain; charset=utf-8",
            b"Method Not Allowed",
            false,
        );
        return;
    }

    let is_head = method == "HEAD";
    match path {
        "/" | "/index.html" | "/phone-lab" | "/phone-lab/" => {
            let html = load_index_html();
            write_response(
                &mut stream,
                "200 OK",
                "text/html; charset=utf-8",
                html.as_bytes(),
                is_head,
            );
        }
        "/health" | "/healthz" => {
            let body = br#"{"ok":true,"app":"phone-lab"}"#;
            write_response(
                &mut stream,
                "200 OK",
                "application/json; charset=utf-8",
                body,
                is_head,
            );
        }
        "/favicon.ico" => {
            write_response(&mut stream, "204 No Content", "image/x-icon", b"", true);
        }
        _ => {
            write_response(
                &mut stream,
                "404 Not Found",
                "text/plain; charset=utf-8",
                b"Not Found",
                is_head,
            );
        }
    }
}

fn main() {
    let host = env::var("HOST").unwrap_or_else(|_| "127.0.0.1".to_string());
    let port = env::var("PORT").unwrap_or_else(|_| "8080".to_string());
    let addr = format!("{host}:{port}");

    let listener = TcpListener::bind(&addr).unwrap_or_else(|err| {
        eprintln!("Failed to bind Phone Lab server on {addr}: {err}");
        std::process::exit(1);
    });

    println!("Phone Lab running at http://{addr}");
    println!("Serving index.html with std::net::TcpListener");

    for incoming in listener.incoming() {
        match incoming {
            Ok(stream) => {
                thread::spawn(move || handle_client(stream));
            }
            Err(err) => {
                eprintln!("Connection error: {err}");
            }
        }
    }
}
