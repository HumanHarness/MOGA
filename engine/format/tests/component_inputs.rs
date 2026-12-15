use moga_format::format::{Output, compile_files};
use moga_format::scene::Item;

const PART: &str = r##"export const params={
  visible:{type:'boolean',default:true}, accent:{type:'boolean',default:false},
  target:{type:'layout'}
};
export default ()=>(<Rect id="mark" when={visible} x={size(target).x} w={accent?30:10} h={15} fill="#111" />);"##;
fn compile(body: &str) -> Output {
    let main = format!(
        r#"import Part from './part.tsx';
    export default (<Composition id="c" width={{500}} height={{240}} duration={{3}}>{body}</Composition>);"#
    );
    compile_files("main.tsx", &|s| match s {
        "part.tsx" => Some(PART.into()),
        "main.tsx" => Some(main.clone()),
        _ => None,
    })
}

#[test]
fn booleans_are_fixed_and_layout_targets_follow_the_caller() {
    let out = compile(
        r##"<Row id="row" x={250} y={120}>
      <Rect id="first" w={[{at:0,value:40},{at:1,value:80}]} h={20} fill="#def"/>
      <Rect id="second" w={100} h={20} fill="#def"/>
    </Row>
    <Part id="a" target={ref("first")} accent={true}/>
    <Part id="b" target={ref("second")} />
    <Part id="off" visible={false}/>
    <Part id="free"/>"##,
    );
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    let c = out.comp.unwrap();
    assert_eq!(c.value_at("off", "visible", 0.), Some(false.into()));
    assert_eq!(c.value_at("a", "visible", 0.), Some(true.into()));
    let marks = |t| {
        c.frame(t)
            .items
            .into_iter()
            .filter_map(|i| match i {
                Item::Box { place, w, h, .. } if h == 15. => Some((place.x, w)),
                _ => None,
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(marks(1.), vec![(-50., 30.), (40., 10.), (0., 10.)]);
    assert_eq!(marks(0.), vec![(-50., 30.), (20., 10.), (0., 10.)]);
    assert_eq!(marks(1.)[1], (40., 10.));
}
#[test]
fn invalid_targets_and_interpolated_switches_fail() {
    for case in [
        r#"<Part id="p" visible={1}/>"#,
        r#"<Part id="p" visible={[{at:0,value:1}]}/>"#,
        r#"<Part id="p" target="title"/>"#,
        r#"<Part id="p" target={ref("absent")}/>"#,
        r#"<Part id="p" target={ref("p")}/>"#,
        r#"<Part id="a" target={ref("b")}/><Part id="b" target={ref("a")}/>"#,
        r#"<Row id="one"><Rect id="slot" w={10} h={10}/></Row><Row id="two"><Rect id="slot" w={5} h={5}/></Row><Part id="p" target={ref("slot")}/>"#,
    ] {
        let out = compile(case);
        assert!(out.errors() > 0, "{case}");
    }
    let out = compile_files("part.tsx", &|_| {
        Some(PART.replace("default:true", "default:1"))
    });
    assert!(out.errors() > 0);
}

#[test]
fn parent_from_graph_is_the_same_sibling_as_a_literal() {
    let body = r#"<Null id="rig" x={-55} /><Part id="p" parent={ref("rig")} />"#;
    let out = compile(body);
    assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
    let comp = out.comp.unwrap();
    assert_eq!(comp.value_at("p", "parent", 0.), Some("rig".into()));
    let literal = compile(&body.replace(r#"{ref("rig")}"#, r#""rig""#));
    assert_eq!(
        format!("{:?}", comp.frame(0.).items),
        format!("{:?}", literal.comp.unwrap().frame(0.).items)
    );
    assert!(compile(&body.replace("ref(\"rig\")", "ref(\"p\")")).errors() > 0);
    assert!(compile(&body.replace("ref(\"rig\")", "ref(\"absent\")")).errors() > 0);
}
