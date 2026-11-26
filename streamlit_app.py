from pathlib import Path
import streamlit as st
import streamlit.components.v1 as components

BASE_DIR = Path(__file__).resolve().parent

st.set_page_config(
    page_title="日商簿記2級 CBT対策アプリ",
    page_icon="📘",
    layout="wide",
    initial_sidebar_state="collapsed",
)

# Streamlitのデフォルト余白を最小化してアプリ本体を広く表示
st.markdown(
    """
    <style>
      .stMainBlockContainer, .block-container {
        padding-top: 0.5rem !important;
        padding-bottom: 0.5rem !important;
        padding-left: 0.75rem !important;
        padding-right: 0.75rem !important;
        max-width: 100% !important;
      }
      header[data-testid="stHeader"] {
        background: transparent;
      }
      iframe {
        border: none !important;
        border-radius: 10px;
      }
    </style>
    """,
    unsafe_allow_html=True,
)


@st.cache_data
def build_standalone_html() -> str:
    """index.html に CSS / JS をすべてインライン展開し、Streamlit iframe 内で単体動作する HTML を生成する。"""
    html = (BASE_DIR / "index.html").read_text(encoding="utf-8")
    css = (BASE_DIR / "css" / "style.css").read_text(encoding="utf-8")

    # 外部CSSリンクをインライン<style>に置換
    html = html.replace(
        '<link rel="stylesheet" href="css/style.css" />',
        f"<style>\n{css}\n</style>",
    )

    # 外部JSスクリプトをインライン<script>に置換（読み込み順序を維持）
    script_files = [
        "js/data/questions_shogyo.js",
        "js/data/questions_kogyo.js",
        "js/data/mock_exams.js",
        "js/storage.js",
        "js/calculator.js",
        "js/app.js",
    ]
    for rel_path in script_files:
        js_code = (BASE_DIR / rel_path).read_text(encoding="utf-8")
        # </script> の誤閉じを防止
        safe_js = js_code.replace("</script>", "<\\/script>")
        html = html.replace(
            f'<script src="{rel_path}" defer></script>',
            f"<script>\n{safe_js}\n</script>",
        )

    return html


with st.sidebar:
    st.title("📘 表示設定")
    frame_height = st.slider(
        "アプリ表示高さ (px)",
        min_value=680,
        max_value=1400,
        value=900,
        step=20,
        help="お使いのモニター解像度に合わせて高さを調整できます。",
    )
    st.caption("日商簿記2級 CBT対策アプリ（90分模擬試験・分野別演習・内蔵電卓）")

standalone_html = build_standalone_html()
components.html(standalone_html, height=frame_height, scrolling=True)
