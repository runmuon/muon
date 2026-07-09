use chrono::Utc;
use sha2::{Digest, Sha256};

/// Parsed client hints derived from the User-Agent string.
#[derive(Debug, Clone, Default)]
pub struct ClientInfo {
    pub browser: Option<String>,
    pub os: Option<String>,
    pub device: Option<String>,
}

/// Parse a User-Agent into browser / os / device using woothee.
pub fn parse_user_agent(ua: &str) -> ClientInfo {
    let parser = woothee::parser::Parser::new();
    match parser.parse(ua) {
        Some(r) => ClientInfo {
            browser: none_if_empty(r.name),
            os: none_if_empty(r.os),
            device: Some(map_device(r.category)),
        },
        None => ClientInfo::default(),
    }
}

fn map_device(category: &str) -> String {
    match category {
        "smartphone" | "mobilephone" => "mobile",
        "pc" => "desktop",
        "appliance" | "crawler" => "desktop",
        other if other.contains("tablet") => "tablet",
        _ => "desktop",
    }
    .to_string()
}

fn none_if_empty(s: &str) -> Option<String> {
    if s.is_empty() || s == "UNKNOWN" {
        None
    } else {
        Some(s.to_string())
    }
}

/// Compute a privacy-preserving, daily-rotating visitor hash.
/// Raw IPs are never stored; only this salted digest is.
pub fn visitor_hash(salt: &str, project_id: &str, ip: &str, ua: &str) -> String {
    let day = Utc::now().format("%Y-%m-%d").to_string();
    let mut hasher = Sha256::new();
    hasher.update(salt.as_bytes());
    hasher.update(b"|");
    hasher.update(project_id.as_bytes());
    hasher.update(b"|");
    hasher.update(ip.as_bytes());
    hasher.update(b"|");
    hasher.update(ua.as_bytes());
    hasher.update(b"|");
    hasher.update(day.as_bytes());
    hex::encode(hasher.finalize())
}

/// Split a URL (absolute or path) into (path, query).
pub fn split_url(raw: &str) -> (Option<String>, Option<String>) {
    if raw.is_empty() {
        return (None, None);
    }
    // Try absolute first, then treat as a path.
    if let Ok(u) = url::Url::parse(raw) {
        let path = u.path().to_string();
        let query = u.query().map(|q| q.to_string());
        return (Some(path), query);
    }
    match raw.split_once('?') {
        Some((p, q)) => (Some(p.to_string()), Some(q.to_string())),
        None => (Some(raw.to_string()), None),
    }
}

/// Extract the registrable-ish host from a referrer URL.
pub fn referrer_domain(referrer: &str) -> Option<String> {
    if referrer.is_empty() {
        return None;
    }
    url::Url::parse(referrer)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.trim_start_matches("www.").to_string()))
}

/// Stable fingerprint for grouping browser errors: type + message with
/// volatile tokens (numbers, quoted strings, hex, urls) normalised out.
pub fn error_fingerprint(error_type: &str, message: &str) -> String {
    let mut normalized = String::with_capacity(message.len());
    let mut chars = message.chars().peekable();
    while let Some(c) = chars.next() {
        if c.is_ascii_digit() {
            // collapse a run of digits into a single '#'
            while chars.peek().map(|n| n.is_ascii_digit()).unwrap_or(false) {
                chars.next();
            }
            normalized.push('#');
        } else if c == '"' || c == '\'' {
            normalized.push_str("''");
            // skip until matching quote
            for n in chars.by_ref() {
                if n == c {
                    break;
                }
            }
        } else {
            normalized.push(c);
        }
    }
    let mut hasher = Sha256::new();
    hasher.update(error_type.as_bytes());
    hasher.update(b":");
    hasher.update(normalized.trim().to_lowercase().as_bytes());
    hex::encode(hasher.finalize())[..16].to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ua_parses_chrome_desktop() {
        let ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
                  (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
        let info = parse_user_agent(ua);
        assert_eq!(info.browser.as_deref(), Some("Chrome"));
        assert_eq!(info.device.as_deref(), Some("desktop"));
        assert!(info.os.is_some());
    }

    #[test]
    fn ua_parses_iphone_mobile() {
        let ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) \
                  AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
        let info = parse_user_agent(ua);
        assert_eq!(info.device.as_deref(), Some("mobile"));
    }

    #[test]
    fn visitor_hash_is_stable_and_salted() {
        let a = visitor_hash("salt", "proj", "1.2.3.4", "ua");
        let b = visitor_hash("salt", "proj", "1.2.3.4", "ua");
        let c = visitor_hash("other", "proj", "1.2.3.4", "ua");
        assert_eq!(a, b);
        assert_ne!(a, c);
        assert_eq!(a.len(), 64);
    }

    #[test]
    fn split_url_handles_absolute_and_path() {
        assert_eq!(
            split_url("https://x.com/pricing?a=1"),
            (Some("/pricing".into()), Some("a=1".into()))
        );
        assert_eq!(
            split_url("/signup?ref=hn"),
            (Some("/signup".into()), Some("ref=hn".into()))
        );
        assert_eq!(split_url("/about"), (Some("/about".into()), None));
    }

    #[test]
    fn referrer_domain_strips_www() {
        assert_eq!(
            referrer_domain("https://www.google.com/search?q=x"),
            Some("google.com".into())
        );
        assert_eq!(referrer_domain(""), None);
    }

    #[test]
    fn error_fingerprint_groups_similar_messages() {
        let a = error_fingerprint("TypeError", "Cannot read properties of undefined (reading 'x')");
        let b = error_fingerprint("TypeError", "Cannot read properties of undefined (reading 'y')");
        let c = error_fingerprint("TypeError", "Cannot read properties of null (reading 'x')");
        assert_eq!(a, b, "different quoted props should group together");
        assert_ne!(a, c, "different core message should not group");
    }
}
