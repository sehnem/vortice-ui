// SPDX-License-Identifier: AGPL-3.0-or-later
//! The engine sidecar: a Python process speaking JSON-RPC 2.0 in length-prefixed
//! frames on its stdio (see the engine's `protocol` module for the frame layout).
//!
//! A reader thread routes each response to the call waiting for its id and hands
//! every notification (job progress, job results) to the `notify` callback. Calls
//! block, so commands run them on the blocking pool. When the engine is gone, every
//! waiting call and every new one fails with the reason.

use serde_json::{Value, json};
use std::collections::HashMap;
use std::io::{BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex};
use std::thread;

const JSON: u8 = b'J';
const BINARY: u8 = b'B';

type Reply = Result<Value, Value>;

/// Receives each notification the engine sends: `{"method": ..., "params": ...}`.
pub type Notify = Arc<dyn Fn(Value) + Send + Sync>;

struct Inner {
    child: Mutex<Option<Child>>,
    stdin: Mutex<Option<ChildStdin>>,
    pending: Mutex<HashMap<u64, Sender<Reply>>>,
    gone: Mutex<Option<String>>,
    next_id: AtomicU64,
    notify: Notify,
}

#[derive(Clone)]
pub struct Engine(Arc<Inner>);

/// How to start the engine: `VORTICE_UI_ENGINE` (a JSON array: program and arguments)
/// when set; otherwise, in development, the engine project next to this crate run
/// through uv. A malformed `VORTICE_UI_ENGINE` is an error, never ignored.
pub fn command(resources: Option<&Path>) -> Result<Command, String> {
    if let Ok(spec) = std::env::var("VORTICE_UI_ENGINE") {
        let argv: Vec<String> = serde_json::from_str(&spec).map_err(|e| {
            format!("VORTICE_UI_ENGINE must be a JSON array of program and arguments: {e}")
        })?;
        let Some((program, args)) = argv.split_first() else {
            return Err("VORTICE_UI_ENGINE is an empty array".into());
        };
        let mut c = Command::new(program);
        c.args(args);
        return Ok(c);
    }
    if let Some(resources) = resources {
        let runtime = resources.join("runtime");
        if runtime.is_dir() {
            return bundled_command(&runtime);
        }
    }
    if !cfg!(debug_assertions) {
        return Err("The bundled Python runtime is missing. Reinstall Vortice.".into());
    }
    let project = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../engine");
    let mut c = Command::new("uv");
    c.args(["run", "--quiet", "--project"])
        .arg(project)
        .args(["python", "-m", "vortice_ui_engine"])
        .env_remove("VIRTUAL_ENV");
    Ok(c)
}

fn bundled_command(runtime: &Path) -> Result<Command, String> {
    let python = runtime.join(if cfg!(windows) {
        "python/python.exe"
    } else {
        "python/bin/python3"
    });
    let packages = runtime.join("site-packages");
    if !python.is_file() || !packages.is_dir() {
        return Err("The bundled Python runtime is incomplete. Reinstall Vortice.".into());
    }
    let mut c = Command::new(python);
    c.args(["-s", "-B", "-m", "vortice_ui_engine"])
        .env("PYTHONPATH", packages)
        .env("PYTHONNOUSERSITE", "1")
        .env("PYTHONDONTWRITEBYTECODE", "1")
        .env_remove("PYTHONHOME")
        .env_remove("VIRTUAL_ENV");
    Ok(c)
}

fn write_frame(w: &mut impl Write, kind: u8, payload: &[u8]) -> std::io::Result<()> {
    let len = u32::try_from(payload.len()).map_err(std::io::Error::other)?;
    w.write_all(&len.to_be_bytes())?;
    w.write_all(&[kind])?;
    w.write_all(payload)?;
    w.flush()
}

fn read_frame(r: &mut impl Read) -> std::io::Result<Option<(u8, Vec<u8>)>> {
    let mut head = [0u8; 5];
    match r.read_exact(&mut head) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(e) => return Err(e),
    }
    let len = u32::from_be_bytes([head[0], head[1], head[2], head[3]]) as usize;
    let mut payload = vec![0u8; len];
    r.read_exact(&mut payload)?;
    Ok(Some((head[4], payload)))
}

impl Engine {
    pub fn start(cmd: Result<Command, String>, notify: Notify) -> Engine {
        let inner = Arc::new(Inner {
            child: Mutex::new(None),
            stdin: Mutex::new(None),
            pending: Mutex::new(HashMap::new()),
            gone: Mutex::new(None),
            next_id: AtomicU64::new(1),
            notify,
        });
        let engine = Engine(inner.clone());
        let mut cmd = match cmd {
            Ok(c) => c,
            Err(reason) => {
                engine.fail(reason);
                return engine;
            }
        };
        let spawned = cmd
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn();
        let mut child = match spawned {
            Ok(c) => c,
            Err(e) => {
                engine.fail(format!("the engine could not be started: {e}"));
                return engine;
            }
        };
        let stdout = child.stdout.take().expect("piped stdout");
        *inner.stdin.lock().unwrap() = child.stdin.take();
        *inner.child.lock().unwrap() = Some(child);
        let reader = engine.clone();
        thread::spawn(move || reader.read_loop(BufReader::new(stdout)));
        engine
    }

    fn read_loop(&self, mut out: impl Read) {
        let reason = loop {
            match read_frame(&mut out) {
                Ok(Some((JSON, payload))) => match serde_json::from_slice::<Value>(&payload) {
                    Ok(msg) => self.route(msg),
                    Err(e) => break format!("the engine sent invalid JSON: {e}"),
                },
                // Binary frames are carried to the webview from M1 on.
                Ok(Some((BINARY, _))) => {}
                Ok(Some((kind, _))) => {
                    break format!("the engine sent an unknown frame kind {kind}");
                }
                Ok(None) => break self.exit_reason(),
                Err(e) => break format!("reading from the engine failed: {e}"),
            }
        };
        self.fail(reason);
    }

    fn exit_reason(&self) -> String {
        let status = self
            .0
            .child
            .lock()
            .unwrap()
            .as_mut()
            .and_then(|c| c.wait().ok());
        match status {
            Some(s) => format!("the engine exited ({s}); its messages are in the app's log"),
            None => "the engine exited".into(),
        }
    }

    fn route(&self, msg: Value) {
        let Some(id) = msg.get("id").and_then(Value::as_u64) else {
            if msg.get("method").is_some() {
                (self.0.notify)(msg);
            }
            return;
        };
        let reply = match msg.get("error") {
            Some(err) => Err(err.clone()),
            None => Ok(msg.get("result").cloned().unwrap_or(Value::Null)),
        };
        if let Some(tx) = self.0.pending.lock().unwrap().remove(&id) {
            let _ = tx.send(reply);
        }
    }

    fn fail(&self, reason: String) {
        *self.0.gone.lock().unwrap() = Some(reason.clone());
        for (_, tx) in self.0.pending.lock().unwrap().drain() {
            let _ = tx.send(Err(Value::String(reason.clone())));
        }
    }

    /// Calls a method and waits for its result.
    pub fn call(&self, method: &str, params: Value) -> Reply {
        if let Some(reason) = self.0.gone.lock().unwrap().clone() {
            return Err(Value::String(reason));
        }
        let id = self.0.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = channel();
        self.0.pending.lock().unwrap().insert(id, tx);
        let request = json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params});
        let sent = match self.0.stdin.lock().unwrap().as_mut() {
            Some(stdin) => write_frame(stdin, JSON, request.to_string().as_bytes()),
            None => Err(std::io::Error::other("the engine has no input")),
        };
        if let Err(e) = sent {
            self.0.pending.lock().unwrap().remove(&id);
            return Err(Value::String(format!(
                "the engine did not take the call: {e}"
            )));
        }
        rx.recv()
            .unwrap_or_else(|_| Err(Value::String("the engine stopped".into())))
    }

    /// Closes the engine's input (it exits at the end of its input) and waits for it.
    pub fn stop(&self) {
        self.0.stdin.lock().unwrap().take();
        if let Some(mut child) = self.0.child.lock().unwrap().take() {
            let _ = child.wait();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_round_trip() {
        let mut buf = Vec::new();
        write_frame(&mut buf, JSON, b"{}").unwrap();
        write_frame(&mut buf, BINARY, &[1, 2, 3]).unwrap();
        let mut r = buf.as_slice();
        assert_eq!(read_frame(&mut r).unwrap(), Some((JSON, b"{}".to_vec())));
        assert_eq!(read_frame(&mut r).unwrap(), Some((BINARY, vec![1, 2, 3])));
        assert_eq!(read_frame(&mut r).unwrap(), None);
    }

    fn quiet() -> Notify {
        Arc::new(|_| {})
    }

    #[test]
    fn notifications_reach_the_callback() {
        let mut cmd = Command::new("python3");
        cmd.args([
            "-c",
            "import sys, struct; b = b'{\"jsonrpc\":\"2.0\",\"method\":\"job.progress\",\"params\":{\"done\":1}}'; sys.stdout.buffer.write(struct.pack('>IB', len(b), 74) + b); sys.stdout.flush(); sys.stdin.buffer.read(1)",
        ]);
        let (tx, rx) = channel();
        let tx = Mutex::new(tx);
        let engine = Engine::start(
            Ok(cmd),
            Arc::new(move |v| {
                let _ = tx.lock().unwrap().send(v);
            }),
        );
        let got = rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap();
        assert_eq!(got["method"], "job.progress");
        assert_eq!(got["params"]["done"], 1);
        engine.stop();
    }

    #[test]
    fn a_missing_program_fails_every_call_with_the_reason() {
        let engine = Engine::start(Ok(Command::new("/nonexistent/vortice-ui-engine")), quiet());
        let err = engine.call("app.hello", json!({})).unwrap_err();
        assert!(
            err.as_str().unwrap().contains("could not be started"),
            "{err}"
        );
    }

    #[test]
    fn an_engine_that_exits_fails_the_waiting_call() {
        let mut cmd = Command::new("python3");
        cmd.args(["-c", "import sys; sys.stdin.buffer.read(1)"]);
        let engine = Engine::start(Ok(cmd), quiet());
        let err = engine.call("app.hello", json!({})).unwrap_err();
        assert!(err.as_str().unwrap().contains("exited"), "{err}");
    }

    #[test]
    fn a_start_error_is_the_reason_of_every_call() {
        let engine = Engine::start(Err("VORTICE_UI_ENGINE is an empty array".into()), quiet());
        let err = engine.call("app.hello", json!({})).unwrap_err();
        assert_eq!(err, "VORTICE_UI_ENGINE is an empty array");
    }

    /// The real engine through uv: the handshake the app makes at startup.
    #[test]
    fn hello_from_the_engine() {
        let engine = Engine::start(command(None), quiet());
        let hello = engine.call("app.hello", json!({})).expect("hello");
        assert!(hello["vortice"].is_string(), "{hello}");
        let err = engine.call("no.such.method", json!({})).unwrap_err();
        assert_eq!(err["code"], -32601);
        engine.stop();
    }
}
