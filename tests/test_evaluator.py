import math

import pytest

from app.evaluator import CalcError, evaluate, format_number


@pytest.mark.parametrize(
    ("expression", "expected"),
    [
        ("2+3*4", 14),
        ("(2+3)*4", 20),
        ("10/4", 2.5),
        ("-2^2", -4),
        ("(-2)^2", 4),
        ("2^3^2", 512),
        ("2^-1", 0.5),
        ("5!", 120),
        ("50%", 0.5),
        ("10 mod 3", 1),
        ("2pi", 2 * math.pi),
        ("3(4+1)", 15),
        ("sqrt(16)+cbrt(27)", 7),
        ("root(16,4)", 2),
        ("(-8)^(1/3)", -2),
        ("log(1000)", 3),
        ("log(8,2)", 3),
        ("ln(e)", 1),
        ("exp(0)", 1),
        ("abs(-5)", 5),
        ("ncr(5,2)", 10),
        ("npr(5,2)", 20),
        ("2×3÷4−1", 0.5),
        ("2**3", 8),
        ("1e3+1", 1001),
    ],
)
def test_arithmetic(expression, expected):
    assert evaluate(expression) == pytest.approx(expected)


@pytest.mark.parametrize(
    ("expression", "mode", "expected"),
    [
        ("sin(30)", "deg", 0.5),
        ("cos(180)", "deg", -1),
        ("tan(45)", "deg", 1),
        ("sin(pi/2)", "rad", 1),
        ("sin(100)", "grad", 1),
        ("asin(1)", "deg", 90),
        ("acos(0)", "rad", math.pi / 2),
        ("asec(2)", "deg", 60),
        ("sinh(0)+cosh(0)", "deg", 1),
    ],
)
def test_trigonometry(expression, mode, expected):
    assert evaluate(expression, mode) == pytest.approx(expected)


def test_trig_noise_is_removed():
    assert evaluate("sin(180)") == 0
    assert evaluate("cos(90)") == 0


@pytest.mark.parametrize(
    ("expression", "message"),
    [
        ("1/0", "dividir entre cero"),
        ("sqrt(-1)", "raíz cuadrada"),
        ("ln(0)", "logaritmo"),
        ("tan(90)", "tan"),
        ("2+", "incompleta"),
        ("(2+3", "paréntesis"),
        ("2+3)", "paréntesis"),
        ("", "vacía"),
        ("foo(2)", "desconocida"),
        ("171!", "Desbordamiento"),
        ("10^400", "Desbordamiento"),
        ("sin(1,2)", "argumento"),
        ("ncr(100000000,5)", "demasiado grande"),
    ],
)
def test_errors(expression, message):
    with pytest.raises(CalcError, match=message):
        evaluate(expression)


@pytest.mark.parametrize(
    "malicious",
    [
        "__import__('os').system('ls')",
        "open('/etc/passwd')",
        "().__class__.__bases__",
        "lambda: 1",
        "[1,2]",
        "a=1",
        "2;import os",
    ],
)
def test_rejects_code_injection(malicious):
    with pytest.raises(CalcError):
        evaluate(malicious)


def test_rejects_long_and_deep_expressions():
    with pytest.raises(CalcError, match="caracteres"):
        evaluate("1+" * 300 + "1")
    with pytest.raises(CalcError, match="anidada"):
        evaluate("(" * 150 + "1" + ")" * 150)


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (0.1 + 0.2, "0.3"),
        (1 / 3, "0.333333333333333"),
        (1e21, "1e+21"),
        (1.5e-10, "1.5e-10"),
        (-42.0, "-42"),
        (0.0, "0"),
    ],
)
def test_format_number(value, expected):
    assert format_number(value) == expected
