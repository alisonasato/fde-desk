"""Renderiza a mesma área de incidentes para FastAPI e GitHub Pages."""
from pathlib import Path

SOURCE = Path(__file__).resolve().parent.parent / "triagem"


def incident_view():
    html = (SOURCE / "interface.html").read_text(encoding="utf-8")
    motor = (SOURCE / "motor.mjs").read_text(encoding="utf-8").replace("export ", "")
    return html.replace("// MOTOR", motor).replace("const local=false", "const local=true")
