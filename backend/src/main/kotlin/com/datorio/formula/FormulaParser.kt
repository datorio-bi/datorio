package com.datorio.formula

import java.math.BigDecimal

/**
 * A formula that cannot be used. The [code] with its [args] lets the interface say it in the language of the reader,
 * [from] and [to] are the place in the text.
 */
class FormulaException(
    val code: String, message: String, val from: Int = 0, val to: Int = 0, val args: Map<String, String> = emptyMap()
) : IllegalArgumentException(message)

/** A part of a parsed formula; [from] and [to] are its place in the text */
sealed class Node(val from: Int, val to: Int) {
    open val children: List<Node> get() = emptyList()

    fun walk(): Sequence<Node> = sequenceOf(this) + children.asSequence().flatMap { it.walk() }

    class Constant(val value: Any?, from: Int, to: Int) : Node(from, to)
    class Column(val name: String, from: Int, to: Int) : Node(from, to)
    class Parameter(val name: String, from: Int, to: Int) : Node(from, to)
    class Negation(val arg: Node, from: Int) : Node(from, arg.to) { override val children get() = listOf(arg) }
    class Not(val arg: Node, from: Int) : Node(from, arg.to) { override val children get() = listOf(arg) }
    class Binary(val op: String, val left: Node, val right: Node) : Node(left.from, right.to) {
        override val children get() = listOf(left, right)
    }
    class InList(val value: Node, val options: List<Node>, to: Int) : Node(value.from, to) { override val children get() = options + value }
    class IsNull(val arg: Node, to: Int) : Node(arg.from, to) { override val children get() = listOf(arg) }
    /** IF and CASE: the value of the first condition that is true */
    class Choice(val branches: List<Pair<Node, Node>>, val otherwise: Node?, from: Int, to: Int) : Node(from, to) {
        override val children get() = branches.flatMap { it.toList() } + listOfNotNull(otherwise)
    }
    class Call(val function: FormulaFunction, val args: List<Node>, val by: List<Node>, from: Int, to: Int) : Node(from, to) {
        override val children get() = args + by
    }
}

/**
 * Formulas of calculated fields: [column], :parameter, numbers, 'text', + - * / % ^ &, comparisons, AND OR NOT, IN,
 * BETWEEN, IS NULL, CASE and the functions of [FormulaFunctions]. A total or a function over the rows may have groups:
 * SUM([sales] BY [region]).
 */
class FormulaParser private constructor(private val text: String) {
    private enum class Kind { NUMBER, TEXT, COLUMN, PARAMETER, NAME, SYMBOL, END }
    private class Token(val kind: Kind, val text: String, val from: Int, val to: Int)

    private val tokens = tokenize()
    private var position = 0
    private var depth = 0
    private var size = 0
    private val token get() = tokens[position]

    private fun parse(): Node {
        if (token.kind == Kind.END) throw FormulaException("empty", "the formula is empty")
        val root = expression()
        if (token.kind != Kind.END) unexpected()
        return root
    }

    // -- Text to tokens --

    private fun tokenize(): List<Token> {
        val result = ArrayList<Token>()
        var i = 0
        while (i < text.length) {
            val c = text[i]
            val start = i
            when {
                c.isWhitespace() || c == '\u00a0' -> { i++; continue }
                c == '[' -> { i = closing(i, ']', "unclosed_column", "a column name has no closing ]"); result += Token(Kind.COLUMN, unescape(start, i, ']'), start, i) }
                c == '\'' || c == '"' -> { i = closing(i, c, "unclosed_text", "a text has no closing quote"); result += Token(Kind.TEXT, unescape(start, i, c), start, i) }
                c.isDigit() || c == '.' && text.getOrNull(i + 1)?.isDigit() == true -> {
                    i = NUMBER.matchAt(text, i)?.range?.last?.plus(1) ?: (i + 1)
                    result += Token(Kind.NUMBER, text.substring(start, i), start, i)
                }
                isNameStart(c) -> { i = nameEnd(i); result += Token(Kind.NAME, text.substring(start, i), start, i) }
                c == ':' && text.getOrNull(i + 1)?.let(::isNameStart) == true -> {
                    i = nameEnd(i + 1)
                    result += Token(Kind.PARAMETER, text.substring(start + 1, i), start, i)
                }
                else -> {
                    val symbol = SYMBOLS.firstOrNull { text.startsWith(it, i) } ?: throw unexpected(c.toString(), i, i + 1)
                    i += symbol.length
                    result += Token(Kind.SYMBOL, symbol, start, i)
                }
            }
        }
        return result + Token(Kind.END, "", text.length, text.length)
    }

    /** The end of a name or a text; its closing character is written twice inside it */
    private fun closing(start: Int, close: Char, code: String, message: String): Int {
        var i = start + 1
        while (i < text.length) {
            if (text[i] != close) i++
            else if (text.getOrNull(i + 1) == close) i += 2
            else return i + 1
        }
        throw FormulaException(code, message, start, text.length)
    }

    private fun unescape(start: Int, end: Int, close: Char) = text.substring(start + 1, end - 1).replace("$close$close", "$close")
    private fun isNameStart(c: Char) = c.isLetter() || c == '_'
    private fun nameEnd(start: Int): Int {
        var i = start
        while (i < text.length && (text[i].isLetterOrDigit() || text[i] == '_')) i++
        return i
    }

    // -- Tokens to nodes --

    private fun unexpected(what: String, from: Int, to: Int) =
        FormulaException("unexpected", "unexpected '$what'", from, to, mapOf("text" to what))

    private fun unexpected(): Nothing {
        if (token.kind == Kind.END) throw FormulaException("unfinished", "the formula is not finished", text.trimEnd().length - 1, text.length)
        throw unexpected(text.substring(token.from, token.to), token.from, token.to)
    }

    private fun isSymbol(vararg symbols: String) = token.kind == Kind.SYMBOL && token.text in symbols
    private fun isWord(word: String, at: Token = token) = at.kind == Kind.NAME && at.text.equals(word, ignoreCase = true)
    private fun next() = tokens[position++]
    private fun takeWord(word: String) = isWord(word).also { if (it) position++ }
    private fun takeSymbol(symbol: String) = isSymbol(symbol).also { if (it) position++ }
    private fun expectSymbol(symbol: String): Token {
        if (!isSymbol(symbol)) expected(symbol)
        return next()
    }
    private fun expectWord(word: String): Token {
        if (!isWord(word)) expected(word)
        return next()
    }
    private fun expected(what: String): Nothing {
        val end = token.kind == Kind.END
        val from = if (end) text.trimEnd().length - 1 else token.from
        throw FormulaException("expected", "expected '$what'${if (end) " at the end" else " before '${text.substring(token.from, token.to)}'"}", from, maxOf(token.to, from + 1), mapOf("text" to what))
    }

    private fun <T : Node> node(created: T): T {
        if (++size > MAX_NODES) throw tooComplex(created)
        return created
    }
    private fun tooComplex(at: Node) = FormulaException("too_complex", "the formula is too complex", at.from, at.to)

    private fun <T> nested(read: () -> T): T {
        if (++depth > MAX_DEPTH) throw FormulaException("too_complex", "the formula is too complex", token.from, token.to)
        return read().also { depth-- }
    }

    private fun expression(): Node = nested { chain({ word("OR") }) { chain({ word("AND") }, ::negated) } }

    private fun word(word: String) = if (takeWord(word)) word else null
    private fun symbol(vararg symbols: String) = if (isSymbol(*symbols)) next().text else null

    private fun chain(operator: () -> String?, operand: () -> Node): Node {
        var left = operand()
        while (true) left = node(Node.Binary(operator() ?: return left, left, operand()))
    }

    private fun negated(): Node {
        val start = token.from
        return if (takeWord("NOT")) node(Node.Not(nested(::negated), start)) else comparison()
    }

    private fun comparison(): Node {
        val left = concatenation()
        symbol("=", "==", "!=", "<>", "<=", ">=", "<", ">")?.let { sign ->
            val op = when (sign) { "==" -> "="; "<>" -> "!="; else -> sign }
            return node(Node.Binary(op, left, concatenation()))
        }
        if (takeWord("IS")) {
            val not = takeWord("NOT")
            return negatedIf(not, node(Node.IsNull(left, expectWord("NULL").to)))
        }
        val not = isWord("NOT") && (isWord("IN", tokens[position + 1]) || isWord("BETWEEN", tokens[position + 1]))
        if (not) position++
        if (takeWord("IN")) {
            expectSymbol("(")
            val options = list()
            return negatedIf(not, node(Node.InList(left, options, expectSymbol(")").to)))
        }
        if (takeWord("BETWEEN")) {
            val low = concatenation()
            expectWord("AND")
            val high = concatenation()
            return negatedIf(not, node(Node.Binary("AND", node(Node.Binary(">=", left, low)), node(Node.Binary("<=", left, high)))))
        }
        return left
    }

    private fun negatedIf(not: Boolean, value: Node) = if (not) node(Node.Not(value, value.from)) else value

    private fun concatenation() = chain({ symbol("&") }) { chain({ symbol("+", "-") }) { chain({ symbol("*", "/", "%") }, ::signed) } }

    private fun signed(): Node {
        val start = token.from
        if (takeSymbol("-")) return node(Node.Negation(nested(::signed), start))
        if (takeSymbol("+")) return nested(::signed)
        val base = value()
        return if (takeSymbol("^")) node(Node.Binary("^", base, nested(::signed))) else base
    }

    private fun list(): List<Node> {
        val items = mutableListOf(expression())
        while (takeSymbol(",")) items += expression()
        return items
    }

    private fun value(): Node {
        val start = token
        return when (start.kind) {
            Kind.NUMBER -> {
                position++
                val number = start.text.toBigDecimalOrNull()?.takeIf { it.fits() } ?: throw unexpected(start.text, start.from, start.to)
                node(Node.Constant(number, start.from, start.to))
            }
            Kind.TEXT -> { position++; node(Node.Constant(start.text, start.from, start.to)) }
            Kind.COLUMN -> { position++; node(Node.Column(start.text, start.from, start.to)) }
            Kind.PARAMETER -> { position++; node(Node.Parameter(start.text, start.from, start.to)) }
            Kind.NAME -> name()
            Kind.SYMBOL -> {
                if (!takeSymbol("(")) unexpected()
                expression().also { expectSymbol(")") }
            }
            Kind.END -> unexpected()
        }
    }

    private fun name(): Node {
        val start = next()
        val constant = when (start.text.uppercase()) {
            "TRUE" -> true
            "FALSE" -> false
            "NULL" -> null
            "CASE" -> return case(start)
            else -> {
                if (isSymbol("(")) return call(start)
                if (start.text.uppercase() in WORDS) throw unexpected(start.text, start.from, start.to)
                throw FormulaException("unknown_name", "unknown name ${start.text}: a column is written as [${start.text}]", start.from, start.to, mapOf("name" to start.text))
            }
        }
        return node(Node.Constant(constant, start.from, start.to))
    }

    private fun case(start: Token): Node {
        val subject = if (isWord("WHEN")) null else expression()
        val branches = mutableListOf<Pair<Node, Node>>()
        do {
            expectWord("WHEN")
            val condition = expression().let { if (subject == null) it else node(Node.Binary("=", subject, it)) }
            expectWord("THEN")
            branches += condition to expression()
        } while (isWord("WHEN"))
        val otherwise = if (takeWord("ELSE")) expression() else null
        return node(Node.Choice(branches, otherwise, start.from, expectWord("END").to))
    }

    private fun call(start: Token): Node {
        val function = FormulaFunctions.find(start.text) ?: throw FormulaException(
            "unknown_function", "unknown function ${start.text}", start.from, start.to, mapOf("name" to start.text.uppercase()))
        expectSymbol("(")
        var args = emptyList<Node>()
        if (function.name == "COUNT" && takeSymbol("*")) { /* COUNT(*) is COUNT() */ }
        else if (!isSymbol(")") && !isWord("BY")) args = list()
        val by = if (isWord("BY")) {
            if (function.scalar != null) throw FormulaException(
                "by_not_allowed", "${function.name} has no groups: BY is for totals and functions over the rows", token.from, token.to, mapOf("name" to function.name))
            position++
            list()
        } else emptyList()
        val end = expectSymbol(")").to
        if (args.size !in function.args) throw FormulaException(
            "arguments", "wrong number of arguments: ${function.signature}", start.from, end, mapOf("signature" to function.signature))
        if (function.unit) checkUnit(args[0])
        if (function.name == "IF") {
            val pairs = args.chunked(2)
            return node(Node.Choice(pairs.filter { it.size == 2 }.map { it[0] to it[1] }, pairs.last().singleOrNull(), start.from, end))
        }
        return node(Node.Call(function, args, by, start.from, end))
    }

    private fun checkUnit(arg: Node) {
        val unit = ((arg as? Node.Constant)?.value as? String)?.lowercase()
        if (unit !in FormulaFunctions.UNITS) {
            val units = FormulaFunctions.UNITS.joinToString { "'$it'" }
            throw FormulaException("unit", "the first argument is one of $units", arg.from, arg.to, mapOf("units" to units))
        }
    }

    companion object {
        const val MAX_LENGTH = 5000
        private const val MAX_NODES = 500
        private const val MAX_DEPTH = 60
        private val NUMBER = Regex("(\\d+\\.?\\d*|\\.\\d+)([eE][+-]?\\d{1,3})?")
        private val SYMBOLS = listOf("<=", ">=", "<>", "!=", "==", "+", "-", "*", "/", "%", "^", "&", "=", "<", ">", "(", ")", ",")
        private val WORDS = setOf("AND", "OR", "NOT", "IN", "BETWEEN", "IS", "WHEN", "THEN", "ELSE", "END", "BY")

        fun parse(formula: String): Node {
            if (formula.length > MAX_LENGTH) throw FormulaException("too_complex", "the formula is longer than $MAX_LENGTH characters")
            return FormulaParser(formula).parse()
        }
    }
}

/** Numbers far beyond the reach of a chart would only take memory and time */
internal fun BigDecimal.fits() = signum() == 0 || precision() - scale() in -300..300
