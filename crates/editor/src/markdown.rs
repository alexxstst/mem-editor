use crate::{Result, Store, FILE_LIMIT};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    pub title: String,
    pub description: Option<String>,
    #[serde(rename = "type")]
    pub category: Option<String>,
    // Индекс в строке WebView, измеренный в кодовых единицах UTF-16.
    pub body_start: usize,
}

fn frontmatter(text: &str) -> Option<(&str, &str)> {
    let rest = text.strip_prefix("---\n")?;
    let end = rest
        .split_inclusive('\n')
        .take_while(|line| line.trim_end() != "---")
        .map(str::len)
        .sum::<usize>();
    let body = rest[end..].strip_prefix("---")?;
    if !body.is_empty() && !body.starts_with('\n') {
        return None;
    }
    Some((&rest[..end], body.trim_start()))
}

fn field(header: &str, key: &str) -> Option<String> {
    let value = header
        .lines()
        .find_map(|line| line.strip_prefix(key))?
        .trim();
    if value.is_empty() {
        return None;
    }
    if value.starts_with('"') {
        if let Ok(decoded) = serde_json::from_str::<String>(value) {
            return Some(decoded);
        }
    }
    Some(
        value
            .strip_prefix('\'')
            .and_then(|s| s.strip_suffix('\''))
            .unwrap_or(value)
            .to_owned(),
    )
}

pub fn preview(store: Store, path: &str, text: &str) -> Info {
    let (meta, mut body) = if store == Store::Claude {
        frontmatter(text).unwrap_or(("", text))
    } else {
        ("", text)
    };
    let heading = body
        .lines()
        .find_map(|line| line.strip_prefix("# ").map(str::trim))
        .map(|s| s.strip_prefix("Task Group:").unwrap_or(s).trim());
    let title = field(meta, "name:")
        .filter(|s| !s.is_empty())
        .or_else(|| heading.filter(|s| !s.is_empty()).map(str::to_owned))
        .unwrap_or_else(|| {
            path.rsplit('/')
                .next()
                .unwrap_or(path)
                .trim_end_matches(".md")
                .replace(['_', '-'], " ")
        });
    if body.lines().next().and_then(|s| s.strip_prefix("# ")) == Some(title.as_str()) {
        body = body.split_once('\n').map_or("", |(_, rest)| rest);
    }
    Info {
        title,
        description: field(meta, "description:"),
        category: field(meta, "type:"),
        body_start: text[..text.len() - body.len()].encode_utf16().count(),
    }
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Heading,
    Bold,
    Italic,
    Code,
    List,
    Quote,
}

#[derive(Debug, Serialize)]
pub struct Edit {
    pub text: String,
    pub start: usize,
    pub end: usize,
}

fn offset(text: &str, pos: usize) -> Result<usize> {
    let mut units = 0;
    for (i, c) in text.char_indices() {
        if units == pos {
            return Ok(i);
        }
        units += c.len_utf16();
        if units > pos {
            break;
        }
    }
    if units == pos {
        Ok(text.len())
    } else {
        Err("Недопустимая граница выделения".into())
    }
}

pub fn format_text(mut text: String, start: usize, end: usize, format: Format) -> Result<Edit> {
    if text.len() > FILE_LIMIT || start > end {
        return Err("Проверьте размер текста и выделение".into());
    }
    let (before, after) = match format {
        Format::Heading => ("## ", ""),
        Format::Bold => ("**", "**"),
        Format::Italic => ("*", "*"),
        Format::Code => ("`", "`"),
        Format::List => ("- ", ""),
        Format::Quote => ("> ", ""),
    };
    let mut left = offset(&text, start)?;
    let mut right = offset(&text, end)?;
    if after.is_empty() {
        left = text[..left].rfind('\n').map_or(0, |i| i + 1);
        if end > start && text[..right].ends_with('\n') {
            right -= 1;
        }
    }
    let source = &text[left..right];
    let content = if after.is_empty() {
        format!("{before}{}", source.replace('\n', &format!("\n{before}")))
    } else {
        format!("{before}{source}{after}")
    };
    if text.len() - source.len() + content.len() > FILE_LIMIT {
        return Err("Размер превышает 4 МиБ".into());
    }
    let base = text[..left].encode_utf16().count();
    let start = base + before.len();
    let end = base + content.encode_utf16().count() - after.len();
    text.replace_range(left..right, &content);
    Ok(Edit { text, start, end })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn formats_utf16_selection_and_rejects_split_surrogate() {
        let edit = format_text("🦀Тест".into(), 2, 6, Format::Bold).unwrap();
        assert_eq!(edit.text, "🦀**Тест**");
        assert_eq!((edit.start, edit.end), (4, 8));
        assert!(format_text("🦀".into(), 1, 2, Format::Code).is_err());
        let edit = format_text("abc\nПривет\n".into(), 1, 11, Format::List).unwrap();
        assert_eq!(edit.text, "- abc\n- Привет\n");
    }
    #[test]
    fn reads_claude_header_and_keeps_unfinished_yaml() {
        let s = "---\nname: \"Заметка 🦀\"\ntype: project\n---\n\n# Заметка 🦀\nтекст";
        let info = preview(Store::Claude, "a.md", s);
        assert_eq!(info.title, "Заметка 🦀");
        assert_eq!(info.body_start, s.encode_utf16().count() - 5);
        assert_eq!(preview(Store::Claude, "a.md", "---\nname: a").body_start, 0);
    }
}
