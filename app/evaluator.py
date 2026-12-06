"""Evaluador matemático seguro.

No usa ``eval`` ni ``exec``: la expresión se convierte en tokens y se
analiza con un parser descendente recursivo que solo conoce los
operadores, funciones y constantes de una lista blanca.

Gramática (de menor a mayor precedencia)::

    expresion := termino (('+' | '-') termino)*
    termino   := unario (('*' | '/' | 'mod') unario | <multiplicación implícita>)*
    unario    := ('+' | '-') unario | potencia
    potencia  := postfijo ('^' unario)?          # asociativa a la derecha
    postfijo  := primario ('!' | '%')*
    primario  := número | constante | función '(' args ')' | '(' expresion ')'
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Callable, Literal

AngleMode = Literal["deg", "rad", "grad"]

MAX_EXPRESSION_LENGTH = 500
MAX_DEPTH = 100
MAX_FACTORIAL = 170
MAX_COMBINATORIAL = 1000


class CalcError(ValueError):
    """Error de evaluación con un mensaje legible para la persona usuaria."""


# --------------------------------------------------------------------------
# Tokenizador
# --------------------------------------------------------------------------

@dataclass(frozen=True)
class Token:
    kind: str  # "num", "ident", "op", "lpar", "rpar", "comma", "end"
    value: str
    pos: int


_TOKEN_RE = re.compile(
    r"""
    (?P<ws>\s+)
  | (?P<num>(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)
  | (?P<ident>[A-Za-zπ_][A-Za-z0-9_]*)
  | (?P<op>\*\*|[-+*/^!%×÷−])
  | (?P<lpar>\()
  | (?P<rpar>\))
  | (?P<comma>[,;])
    """,
    re.VERBOSE,
)

_OP_ALIASES = {"**": "^", "×": "*", "÷": "/", "−": "-"}


def tokenize(expression: str) -> list[Token]:
    tokens: list[Token] = []
    pos = 0
    while pos < len(expression):
        match = _TOKEN_RE.match(expression, pos)
        if not match:
            raise CalcError(f"Carácter no válido «{expression[pos]}» en la posición {pos + 1}")
        kind = match.lastgroup
        value = match.group()
        if kind == "op":
            value = _OP_ALIASES.get(value, value)
        if kind == "ident":
            value = value.lower()
        if kind != "ws":
            tokens.append(Token(kind, value, pos))
        pos = match.end()
    tokens.append(Token("end", "", pos))
    return tokens


# --------------------------------------------------------------------------
# Funciones y constantes permitidas
# --------------------------------------------------------------------------

CONSTANTS: dict[str, float] = {
    "pi": math.pi,
    "π": math.pi,
    "e": math.e,
    "tau": math.tau,
}


def _clean(value: float) -> float:
    """Elimina el ruido de coma flotante en resultados trigonométricos."""
    rounded = round(value, 15)
    return 0.0 if rounded == 0 else rounded


def _factorial(x: float) -> float:
    if x < 0:
        raise CalcError("El factorial no está definido para números negativos")
    if float(x).is_integer():
        if x > MAX_FACTORIAL:
            raise CalcError("Desbordamiento: el factorial es demasiado grande")
        return float(math.factorial(int(x)))
    if x > MAX_FACTORIAL:
        raise CalcError("Desbordamiento: el factorial es demasiado grande")
    return math.gamma(x + 1)


def _sqrt(x: float) -> float:
    if x < 0:
        raise CalcError("Entrada no válida: raíz cuadrada de un número negativo")
    return math.sqrt(x)


def _root(x: float, n: float) -> float:
    if n == 0:
        raise CalcError("El índice de la raíz no puede ser cero")
    if x < 0:
        if float(n).is_integer() and int(n) % 2 == 1:
            return -((-x) ** (1 / n))
        raise CalcError("Entrada no válida: raíz par de un número negativo")
    return x ** (1 / n)


def _log(x: float, base: float = 10.0) -> float:
    if x <= 0:
        raise CalcError("Entrada no válida: el logaritmo requiere un número positivo")
    if base <= 0 or base == 1:
        raise CalcError("Base de logaritmo no válida")
    if base == 10:
        return math.log10(x)
    if base == 2:
        return math.log2(x)
    return math.log(x, base)


def _ln(x: float) -> float:
    if x <= 0:
        raise CalcError("Entrada no válida: el logaritmo requiere un número positivo")
    return math.log(x)


def _combinations(n: float, k: float) -> float:
    if not (float(n).is_integer() and float(k).is_integer()) or n < 0 or k < 0:
        raise CalcError("nCr requiere enteros no negativos")
    if n > MAX_COMBINATORIAL:
        raise CalcError(f"nCr: n es demasiado grande (máximo {MAX_COMBINATORIAL})")
    return float(math.comb(int(n), int(k)))


def _permutations(n: float, k: float) -> float:
    if not (float(n).is_integer() and float(k).is_integer()) or n < 0 or k < 0:
        raise CalcError("nPr requiere enteros no negativos")
    if n > MAX_COMBINATORIAL:
        raise CalcError(f"nPr: n es demasiado grande (máximo {MAX_COMBINATORIAL})")
    return float(math.perm(int(n), int(k)))


@dataclass(frozen=True)
class Function:
    impl: Callable[..., float]
    min_args: int = 1
    max_args: int = 1
    trig: Literal["in", "out", None] = None  # convierte el ángulo de entrada o salida


def _recip_trig(fn: Callable[[float], float], name: str) -> Callable[[float], float]:
    def inner(x: float) -> float:
        value = _clean(fn(x))
        if value == 0:
            raise CalcError(f"Entrada no válida para {name}")
        return 1 / value

    return inner


def _tan(x: float) -> float:
    if _clean(math.cos(x)) == 0:
        raise CalcError("Entrada no válida para tan")
    return math.tan(x)


def _domain(fn: Callable[[float], float], name: str) -> Callable[[float], float]:
    def inner(x: float) -> float:
        try:
            return fn(x)
        except (ValueError, ZeroDivisionError):
            raise CalcError(f"Entrada no válida para {name}") from None

    return inner


FUNCTIONS: dict[str, Function] = {
    # Trigonometría (la entrada es un ángulo)
    "sin": Function(math.sin, trig="in"),
    "cos": Function(math.cos, trig="in"),
    "tan": Function(_tan, trig="in"),
    "sec": Function(_recip_trig(math.cos, "sec"), trig="in"),
    "csc": Function(_recip_trig(math.sin, "csc"), trig="in"),
    "cot": Function(_recip_trig(math.tan, "cot"), trig="in"),
    # Trigonometría inversa (la salida es un ángulo)
    "asin": Function(_domain(math.asin, "asin"), trig="out"),
    "acos": Function(_domain(math.acos, "acos"), trig="out"),
    "atan": Function(math.atan, trig="out"),
    "asec": Function(_domain(lambda x: math.acos(1 / x), "asec"), trig="out"),
    "acsc": Function(_domain(lambda x: math.asin(1 / x), "acsc"), trig="out"),
    "acot": Function(lambda x: math.pi / 2 - math.atan(x), trig="out"),
    # Hiperbólicas
    "sinh": Function(math.sinh),
    "cosh": Function(math.cosh),
    "tanh": Function(math.tanh),
    "asinh": Function(math.asinh),
    "acosh": Function(_domain(math.acosh, "acosh")),
    "atanh": Function(_domain(math.atanh, "atanh")),
    "sech": Function(lambda x: 1 / math.cosh(x)),
    "csch": Function(_domain(lambda x: 1 / math.sinh(x), "csch")),
    "coth": Function(_domain(lambda x: math.cosh(x) / math.sinh(x), "coth")),
    # Raíces, potencias y logaritmos
    "sqrt": Function(_sqrt),
    "cbrt": Function(lambda x: _root(x, 3)),
    "root": Function(_root, 2, 2),
    "exp": Function(math.exp),
    "log": Function(_log, 1, 2),
    "ln": Function(_ln),
    "log2": Function(lambda x: _log(x, 2)),
    # Otras
    "abs": Function(abs),
    "floor": Function(math.floor),
    "ceil": Function(math.ceil),
    "round": Function(round),
    "fact": Function(_factorial),
    "ncr": Function(_combinations, 2, 2),
    "npr": Function(_permutations, 2, 2),
}

_TO_RADIANS = {"deg": math.pi / 180, "rad": 1.0, "grad": math.pi / 200}


# --------------------------------------------------------------------------
# Parser / evaluador
# --------------------------------------------------------------------------

class _Parser:
    def __init__(self, tokens: list[Token], angle_mode: AngleMode) -> None:
        self.tokens = tokens
        self.i = 0
        self.depth = 0
        self.angle_factor = _TO_RADIANS[angle_mode]

    # Utilidades -----------------------------------------------------------
    @property
    def current(self) -> Token:
        return self.tokens[self.i]

    def advance(self) -> Token:
        token = self.tokens[self.i]
        self.i += 1
        return token

    def expect(self, kind: str, message: str) -> Token:
        if self.current.kind != kind:
            raise CalcError(message)
        return self.advance()

    def is_op(self, *values: str) -> bool:
        return self.current.kind == "op" and self.current.value in values

    def starts_operand(self) -> bool:
        tok = self.current
        return tok.kind in ("num", "ident", "lpar") and tok.value != "mod"

    def enter(self) -> None:
        self.depth += 1
        if self.depth > MAX_DEPTH:
            raise CalcError("La expresión está demasiado anidada")

    def leave(self) -> None:
        self.depth -= 1

    # Gramática --------------------------------------------------------------
    def parse(self) -> float:
        if self.current.kind == "end":
            raise CalcError("La expresión está vacía")
        value = self.expression()
        if self.current.kind == "rpar":
            raise CalcError("Hay un paréntesis de cierre sin apertura")
        if self.current.kind != "end":
            raise CalcError(f"Símbolo inesperado «{self.current.value}»")
        return value

    def expression(self) -> float:
        self.enter()
        value = self.term()
        while self.is_op("+", "-"):
            op = self.advance().value
            right = self.term()
            value = value + right if op == "+" else value - right
        self.leave()
        return value

    def term(self) -> float:
        value = self.unary()
        while True:
            if self.is_op("*"):
                self.advance()
                value *= self.unary()
            elif self.is_op("/"):
                self.advance()
                divisor = self.unary()
                if divisor == 0:
                    raise CalcError("No se puede dividir entre cero")
                value /= divisor
            elif self.current.kind == "ident" and self.current.value == "mod":
                self.advance()
                divisor = self.unary()
                if divisor == 0:
                    raise CalcError("No se puede calcular el módulo entre cero")
                value = math.fmod(value, divisor)
            elif self.starts_operand():
                # Multiplicación implícita: 2π, 3(4+1), (2)(3)
                value *= self.unary()
            else:
                return value

    def unary(self) -> float:
        if self.is_op("-"):
            self.advance()
            self.enter()
            value = -self.unary()
            self.leave()
            return value
        if self.is_op("+"):
            self.advance()
            self.enter()
            value = self.unary()
            self.leave()
            return value
        return self.power()

    def power(self) -> float:
        base = self.postfix()
        if self.is_op("^"):
            self.advance()
            self.enter()
            exponent = self.unary()
            self.leave()
            return _pow(base, exponent)
        return base

    def postfix(self) -> float:
        value = self.primary()
        while self.is_op("!", "%"):
            op = self.advance().value
            value = _factorial(value) if op == "!" else value / 100
        return value

    def primary(self) -> float:
        tok = self.current
        if tok.kind == "num":
            self.advance()
            return float(tok.value)
        if tok.kind == "lpar":
            self.advance()
            value = self.expression()
            self.expect("rpar", "Falta un paréntesis de cierre")
            return value
        if tok.kind == "ident":
            self.advance()
            if tok.value in FUNCTIONS:
                return self.call(tok.value)
            if tok.value in CONSTANTS:
                return CONSTANTS[tok.value]
            raise CalcError(f"Función o constante desconocida «{tok.value}»")
        if tok.kind == "end":
            raise CalcError("La expresión está incompleta")
        raise CalcError(f"Símbolo inesperado «{tok.value}»")

    def call(self, name: str) -> float:
        fn = FUNCTIONS[name]
        self.expect("lpar", f"Se esperaba «(» después de {name}")
        args: list[float] = []
        if self.current.kind != "rpar":
            args.append(self.expression())
            while self.current.kind == "comma":
                self.advance()
                args.append(self.expression())
        self.expect("rpar", "Falta un paréntesis de cierre")
        if not fn.min_args <= len(args) <= fn.max_args:
            expected = (
                str(fn.min_args)
                if fn.min_args == fn.max_args
                else f"entre {fn.min_args} y {fn.max_args}"
            )
            raise CalcError(f"{name} espera {expected} argumento(s)")
        if fn.trig == "in":
            return _clean(fn.impl(args[0] * self.angle_factor))
        if fn.trig == "out":
            return _clean(fn.impl(*args) / self.angle_factor)
        return float(fn.impl(*args))


def _pow(base: float, exponent: float) -> float:
    if base == 0 and exponent < 0:
        raise CalcError("No se puede dividir entre cero")
    if base < 0 and not float(exponent).is_integer():
        # Permite raíces impares de negativos: (-8)^(1/3) = -2
        inverse = 1 / exponent
        if abs(inverse - round(inverse)) < 1e-9 and round(inverse) % 2 == 1:
            return -((-base) ** exponent)
        raise CalcError("Entrada no válida: potencia fraccionaria de un número negativo")
    return math.pow(base, exponent)


def evaluate(expression: str, angle_mode: AngleMode = "deg") -> float:
    """Evalúa ``expression`` de forma segura y devuelve un ``float``.

    Lanza :class:`CalcError` con un mensaje en español si la expresión no
    es válida o el resultado no se puede representar.
    """
    if angle_mode not in _TO_RADIANS:
        raise CalcError("Modo de ángulo no válido")
    if len(expression) > MAX_EXPRESSION_LENGTH:
        raise CalcError(f"La expresión supera los {MAX_EXPRESSION_LENGTH} caracteres")
    try:
        result = _Parser(tokenize(expression), angle_mode).parse()
    except OverflowError:
        raise CalcError("Desbordamiento: el resultado es demasiado grande") from None
    except ZeroDivisionError:
        raise CalcError("No se puede dividir entre cero") from None
    except RecursionError:
        raise CalcError("La expresión está demasiado anidada") from None
    if math.isnan(result):
        raise CalcError("Resultado no definido")
    if math.isinf(result):
        raise CalcError("Desbordamiento: el resultado es demasiado grande")
    return result


def format_number(value: float) -> str:
    """Formatea con hasta 15 cifras significativas, sin ruido de coma flotante."""
    if value == 0:
        return "0"
    text = f"{value:.15g}"
    if "e" in text:
        mantissa, exp = text.split("e")
        if "." in mantissa:
            mantissa = mantissa.rstrip("0").rstrip(".")
        return f"{mantissa}e{int(exp):+d}"
    return text
