//! `moga-format tree|lines|print|check <file>`: the format's four answers for a file, as the web version gets them from
//! the Wasm (print reads a tree as JSON).
fn main() {
    let args: Vec<String> = std::env::args().collect();
    let (Some(cmd), Some(file)) = (args.get(1), args.get(2)) else {
        eprintln!("usage: moga-format tree|lines|print|check <file>");
        std::process::exit(2)
    };
    let text = std::fs::read_to_string(file).unwrap_or_else(|e| {
        eprintln!("{file}: {e}");
        std::process::exit(2)
    });
    match cmd.as_str() {
        "tree" => println!("{}", moga_format::tree_json(&text)),
        "lines" => println!("{}", moga_format::lines_json(&text)),
        "check" => println!("{}", moga_format::check_json(&text)),
        "print" => match moga_format::print_json(&text) {
            Ok(s) => print!("{s}"),
            Err(e) => {
                eprintln!("{e}");
                std::process::exit(1)
            }
        },
        _ => {
            eprintln!("usage: moga-format tree|lines|print|check <file>");
            std::process::exit(2)
        }
    }
}
