//! Alerts from monitoring: messages for chat webhooks (Teams Workflows, Slack, plain JSON).
use crate::storage::R;
use serde_json::{json, Value as V};

/// Lines beyond this are folded into one "and N more" line, so a fleet-wide outage stays one readable message.
pub const MAX_LINES: usize = 25;

pub fn check_url(url: &str) -> R<()> {
    let rest = url
        .strip_prefix("https://")
        .ok_or("Adres webhooka musi zaczynać się od https://")?;
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    if url.len() > 2048
        || host.is_empty()
        || url.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err("Niepoprawny adres webhooka".into());
    }
    Ok(())
}

fn fold(lines: &[String]) -> Vec<String> {
    let mut out: Vec<String> = lines
        .iter()
        .take(MAX_LINES)
        .map(|l| l.chars().take(300).collect())
        .collect();
    if lines.len() > MAX_LINES {
        out.push(format!("… i {} więcej", lines.len() - MAX_LINES));
    }
    out
}

pub fn payload(format: &str, title: &str, lines: &[String]) -> R<V> {
    let title: String = title.chars().take(200).collect();
    let lines = fold(lines);
    Ok(match format {
        // Power Automate "When a Teams webhook request is received" expects an Adaptive Card attachment.
        "teams" => {
            let mut body = vec![
                json!({"type":"TextBlock","text":title,"weight":"Bolder","size":"Medium","wrap":true}),
            ];
            body.extend(
                lines
                    .iter()
                    .map(|l| json!({"type":"TextBlock","text":l,"wrap":true,"spacing":"Small"})),
            );
            json!({"type":"message","attachments":[{"contentType":"application/vnd.microsoft.card.adaptive","contentUrl":null,
                "content":{"$schema":"http://adaptivecards.io/schemas/adaptive-card.json","type":"AdaptiveCard","version":"1.4","body":body}}]})
        }
        "slack" => {
            json!({"text": format!("*{}*\n{}", title, lines.iter().map(|l| format!("• {l}")).collect::<Vec<_>>().join("\n"))})
        }
        "json" => json!({"source":"PrintHUB","title":title,"lines":lines}),
        _ => return Err("Nieznany format webhooka".into()),
    })
}

pub fn send(url: &str, format: &str, title: &str, lines: &[String]) -> R<()> {
    check_url(url)?;
    let body = payload(format, title, lines)?;
    let response = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?
        .post(url)
        .json(&body)
        .send()
        .map_err(|e| format!("Webhook nie odpowiada: {e}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "Webhook odrzucił wiadomość: HTTP {}",
            response.status().as_u16()
        ));
    }
    Ok(())
}

#[test]
fn payloads() {
    assert!(check_url("http://example.com/x").is_err());
    assert!(check_url("https:///x").is_err());
    assert!(check_url("https://example.com/a b").is_err());
    assert!(check_url("https://prod-00.westeurope.logic.azure.com/workflows/abc?sig=1").is_ok());
    let lines: Vec<String> = (0..30)
        .map(|i| format!("Drukarka {i} · Brak nośnika"))
        .collect();
    let t = payload("teams", "5 drukarek wymaga uwagi", &lines).unwrap();
    let body = t["attachments"][0]["content"]["body"].as_array().unwrap();
    assert_eq!(body.len(), 1 + MAX_LINES + 1);
    assert_eq!(body.last().unwrap()["text"], "… i 5 więcej");
    let s = payload("slack", "Alarm", &lines[..2]).unwrap();
    assert_eq!(
        s["text"],
        "*Alarm*\n• Drukarka 0 · Brak nośnika\n• Drukarka 1 · Brak nośnika"
    );
    assert_eq!(payload("json", "A", &[]).unwrap()["lines"], json!([]));
    assert!(payload("smtp", "A", &[]).is_err());
}
