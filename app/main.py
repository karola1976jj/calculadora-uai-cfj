"""API de la calculadora científica (FastAPI + Uvicorn)."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import __version__
from .evaluator import (
    CONSTANTS,
    FUNCTIONS,
    MAX_EXPRESSION_LENGTH,
    CalcError,
    evaluate,
    format_number,
)

STATIC_DIR = Path(__file__).parent / "static"

app = FastAPI(
    title="Calculadora científica",
    description="API de evaluación segura de expresiones matemáticas.",
    version=__version__,
)


class EvaluateRequest(BaseModel):
    expression: str = Field(
        ...,
        min_length=1,
        max_length=MAX_EXPRESSION_LENGTH,
        examples=["2^10 + sqrt(16)", "sin(30) + cos(60)"],
    )
    angle_mode: Literal["deg", "rad", "grad"] = "deg"


class EvaluateResponse(BaseModel):
    expression: str
    result: float
    display: str
    angle_mode: str


class ErrorResponse(BaseModel):
    error: str


@app.exception_handler(CalcError)
async def calc_error_handler(_: Request, exc: CalcError) -> JSONResponse:
    return JSONResponse(status_code=400, content={"error": str(exc)})


@app.get("/api/health", tags=["sistema"])
def health() -> dict[str, str]:
    return {"status": "ok", "version": __version__}


@app.post(
    "/api/evaluate",
    response_model=EvaluateResponse,
    responses={400: {"model": ErrorResponse, "description": "Expresión no válida"}},
    tags=["cálculo"],
)
def evaluate_expression(payload: EvaluateRequest) -> EvaluateResponse:
    """Evalúa una expresión matemática sin usar `eval`."""
    result = evaluate(payload.expression, payload.angle_mode)
    return EvaluateResponse(
        expression=payload.expression,
        result=result,
        display=format_number(result),
        angle_mode=payload.angle_mode,
    )


@app.get("/api/functions", tags=["cálculo"])
def list_functions() -> dict[str, list[str]]:
    """Lista las funciones, constantes y operadores admitidos."""
    return {
        "functions": sorted(FUNCTIONS),
        "constants": sorted(CONSTANTS),
        "operators": ["+", "-", "*", "/", "^", "!", "%", "mod", "(", ")"],
    }


@app.get("/", include_in_schema=False)
def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
