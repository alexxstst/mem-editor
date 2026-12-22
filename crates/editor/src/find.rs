use crate::Result;
use serde::Serialize;

// Даже для документа из миллионов одинаковых символов передаём в WebView
// ограниченное число диапазонов. Счётчик охватывает весь черновик.
const PAGE: usize = 500;

#[derive(Default, Debug, Serialize)]
pub struct Matches {
    pub total: usize,
    pub first: usize,
    pub ranges: Vec<(usize, usize)>,
}

pub fn find_in_draft(text: &str, query: &str, index: usize) -> Result<Matches> {
    let mut result = Matches {
        first: index / PAGE * PAGE,
        ..Default::default()
    };
    if query.is_empty() {
        return Ok(result);
    }
    if query.encode_utf16().count() > 512 {
        return Err("Для поиска введите до 512 символов".into());
    }
    let pattern = regex::RegexBuilder::new(&regex::escape(query))
        .case_insensitive(true)
        .build()
        .map_err(|_| "Не удалось выполнить поиск")?;
    let (mut byte, mut units) = (0, 0);
    for found in pattern.find_iter(text) {
        if result.total >= result.first && result.ranges.len() < PAGE {
            // textarea измеряет выделение в UTF-16. Не пересчитываем префикс заново для каждой позиции.
            let start = units + text[byte..found.start()].encode_utf16().count();
            units = start + found.as_str().encode_utf16().count();
            byte = found.end();
            result.ranges.push((start, units));
        }
        result.total += 1;
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn literal_unicode_offsets() {
        let hits = find_in_draft("🦀ТеСт [a.*]\nтест", "тест", 0).unwrap();
        assert_eq!(hits.ranges, [(2, 6), (13, 17)]);
        assert_eq!(
            find_in_draft("a [a.*] a", "[a.*]", 0).unwrap().ranges,
            [(2, 7)]
        );
        assert_eq!(find_in_draft("abc", "", 0).unwrap().total, 0);
        assert_eq!(find_in_draft("abc", "zzz", 0).unwrap().total, 0);
        assert_eq!(find_in_draft("А🦀Б", "🦀", 0).unwrap().ranges, [(1, 3)]);
    }

    #[test]
    fn navigation_across_many_hits() {
        let text = "а ".repeat(1201);
        let first = find_in_draft(&text, "А", 0).unwrap();
        assert_eq!(first.total, 1201);
        assert_eq!(first.ranges.len(), PAGE);
        let last = find_in_draft(&text, "а", 1200).unwrap();
        assert_eq!(last.first, 1000);
        assert_eq!(last.ranges.last(), Some(&(2400, 2401)));
    }
}
