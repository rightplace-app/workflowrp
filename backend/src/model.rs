//! The pure parts: input checks, the `meta.json` record and its ordering.
//! Nothing here calls the host.

use rp_applet_guest::MethodError;
use serde_json::{json, Map, Value};

pub const NAME_MAX: usize = 120;
pub const DESCRIPTION_MAX: usize = 2000;
pub const SCRIPT_MAX_BYTES: usize = 1 << 20;
pub const ID_MAX: usize = 64;
pub const ICON_NAME_MAX: usize = 64;
pub const ICON_COLOR_MAX: usize = 32;

pub const META_FILE: &str = "meta.json";
pub const SCRIPT_FILE: &str = "index.rp";

pub fn fail(code: &str, message: impl Into<String>) -> MethodError {
    MethodError::coded(code, message)
}

/// `{ name, color }`, as the retired Applet stored it.
#[derive(Debug, Clone, PartialEq)]
pub struct Icon {
    pub name: String,
    pub color: String,
}

impl Icon {
    pub fn to_value(&self) -> Value {
        json!({ "name": self.name, "color": self.color })
    }
}

/// `<workflowId>/meta.json`.
#[derive(Debug, Clone, PartialEq)]
pub struct Meta {
    pub id: String,
    pub name: String,
    pub description: String,
    pub icon: Option<Icon>,
    pub created_at: u64,
    pub updated_at: u64,
}

impl Meta {
    pub fn to_value(&self) -> Value {
        json!({
            "id": self.id,
            "name": self.name,
            "description": self.description,
            "icon": self.icon.as_ref().map(Icon::to_value),
            "createdAt": self.created_at,
            "updatedAt": self.updated_at,
        })
    }

    /// The row `list` answers: no `createdAt`.
    pub fn to_list_row(&self) -> Value {
        json!({
            "id": self.id,
            "name": self.name,
            "description": self.description,
            "icon": self.icon.as_ref().map(Icon::to_value),
            "updatedAt": self.updated_at,
        })
    }

    /// Reads a stored record. `folder_id` is the folder's name: it is the id,
    /// whatever the file says, so that a copied folder is its own workflow.
    /// `None` when the text is not a record at all.
    pub fn parse(folder_id: &str, text: &str) -> Option<Meta> {
        let Value::Object(map) = serde_json::from_str::<Value>(text).ok()? else { return None };
        let name = map.get("name")?.as_str()?.to_owned();
        let time = |key: &str| map.get(key).and_then(Value::as_f64).filter(|n| n.is_finite() && *n >= 0.0).map(|n| n as u64).unwrap_or(0);
        let icon = map.get("icon").and_then(|icon| {
            Some(Icon { name: icon.get("name")?.as_str()?.to_owned(), color: icon.get("color")?.as_str()?.to_owned() })
        });
        Some(Meta {
            id: folder_id.to_owned(),
            name,
            description: map.get("description").and_then(Value::as_str).unwrap_or_default().to_owned(),
            icon,
            created_at: time("createdAt"),
            updated_at: time("updatedAt"),
        })
    }
}

/// Newest first by when it was made, so a workflow stays where it is while it is
/// edited; the id settles a tie.
pub fn sort_newest_first(rows: &mut [Meta]) {
    rows.sort_by(|a, b| b.created_at.cmp(&a.created_at).then_with(|| a.id.cmp(&b.id)));
}

/// An id is one path segment: letters, digits, `-` and `_`, at most 64. This is
/// what keeps every path inside the Resource's folder.
pub fn is_safe_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= ID_MAX && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub fn check_id(id: &str) -> Result<(), MethodError> {
    if is_safe_id(id) {
        Ok(())
    } else {
        Err(fail("INVALID_ID", "id must be 1 to 64 letters, digits, - or _"))
    }
}

/// The Resource's folder, relative to the project: no `..`, no absolute path,
/// no empty segment. Answers it with `/` and no trailing separator.
pub fn clean_folder(folder: &str) -> Option<String> {
    let normal = folder.replace('\\', "/");
    let trimmed = normal.trim_end_matches('/');
    if trimmed.is_empty() || trimmed.starts_with('/') || trimmed.contains(':') {
        return None;
    }
    if trimmed.split('/').any(|part| part.is_empty() || part == "." || part == "..") {
        return None;
    }
    Some(trimmed.to_owned())
}

pub fn object(params: &Value) -> Result<Map<String, Value>, MethodError> {
    match params {
        Value::Null => Ok(Map::new()),
        Value::Object(map) => Ok(map.clone()),
        _ => Err(fail("INVALID_PARAMS", "params must be an object")),
    }
}

pub fn req_str(map: &Map<String, Value>, key: &str) -> Result<String, MethodError> {
    match map.get(key) {
        Some(Value::String(text)) => Ok(text.clone()),
        _ => Err(fail("INVALID_PARAMS", format!("{key} is required and must be text"))),
    }
}

/// Absent or `null` is `None`.
pub fn opt_str(map: &Map<String, Value>, key: &str) -> Result<Option<String>, MethodError> {
    match map.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(text)) => Ok(Some(text.clone())),
        Some(_) => Err(fail("INVALID_PARAMS", format!("{key} must be text"))),
    }
}

/// Absent or `null` is `None`.
pub fn opt_time(map: &Map<String, Value>, key: &str) -> Result<Option<u64>, MethodError> {
    match map.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => value.as_u64().map(Some).ok_or_else(|| fail("INVALID_PARAMS", format!("{key} must be a time in milliseconds"))),
    }
}

/// One line, trimmed, 1 to 120 characters.
pub fn clean_name(name: &str) -> Result<String, MethodError> {
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() {
        return Err(fail("NAME_REQUIRED", "name must not be empty"));
    }
    if name.chars().count() > NAME_MAX {
        return Err(fail("NAME_TOO_LONG", format!("name is longer than {NAME_MAX} characters")));
    }
    Ok(name)
}

/// `<name> copy`, then `<name> copy 2` and so on when that is taken. A long name is cut to fit.
pub fn copy_name(name: &str, taken: &[String]) -> String {
    let with = |ending: &str| {
        let room = NAME_MAX - ending.chars().count();
        format!("{}{ending}", name.chars().take(room).collect::<String>().trim_end())
    };
    let first = with(" copy");
    if !taken.contains(&first) {
        return first;
    }
    (2..).map(|n| with(&format!(" copy {n}"))).find(|made| !taken.contains(made)).unwrap_or(first)
}

pub fn limit_param(map: &Map<String, Value>, default: usize, max: usize) -> Result<usize, MethodError> {
    match map.get("limit") {
        None | Some(Value::Null) => Ok(default),
        Some(value) => value
            .as_u64()
            .map(|limit| limit as usize)
            .filter(|limit| (1..=max).contains(limit))
            .ok_or_else(|| fail("INVALID_PARAMS", format!("limit must be a whole number from 1 to {max}"))),
    }
}

pub fn clean_description(description: &str) -> Result<String, MethodError> {
    let description = description.trim();
    if description.chars().count() > DESCRIPTION_MAX {
        return Err(fail("DESCRIPTION_TOO_LONG", format!("description is longer than {DESCRIPTION_MAX} characters")));
    }
    Ok(description.to_owned())
}

pub fn check_script(script: &str) -> Result<(), MethodError> {
    if script.len() > SCRIPT_MAX_BYTES {
        return Err(fail("SCRIPT_TOO_LARGE", "script is larger than 1 MiB"));
    }
    Ok(())
}

/// `Ok(None)`: the key is absent (leave the icon as it is). `Ok(Some(None))`:
/// `null` (no icon). `Ok(Some(Some(icon)))`: `{ name, color }`.
pub fn icon_param(map: &Map<String, Value>) -> Result<Option<Option<Icon>>, MethodError> {
    let invalid = || fail("ICON_INVALID", "icon must be null or { name, color }, both short text");
    match map.get("icon") {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(None)),
        Some(Value::Object(icon)) => {
            let part = |key: &str, max: usize| {
                icon.get(key).and_then(Value::as_str).map(str::trim).filter(|text| !text.is_empty() && text.chars().count() <= max).map(str::to_owned)
            };
            match (part("name", ICON_NAME_MAX), part("color", ICON_COLOR_MAX)) {
                (Some(name), Some(color)) => Ok(Some(Some(Icon { name, color }))),
                _ => Err(invalid()),
            }
        }
        Some(_) => Err(invalid()),
    }
}
