import * as vscode from 'vscode';

interface CodeMetrics {
    linesOfCode: number;
    functions: number;
    classes: number;
    complexityByFunction: Array<{ name: string; complexity: number }>;
    totalComplexity: number;
}

interface FunctionInfo {
    name: string;
    startLine: number;
    endLine: number;
    complexity: number;
}

function analyzeCppFile(text: string): CodeMetrics {
    const lines = text.split('\n');
    
    let linesOfCode = 0;
    let inMultiLineComment = false;
    
    for (const line of lines) {
        const trimmed = line.trim();
        
        if (trimmed === '') {
            continue;
        }
        
        if (inMultiLineComment) {
            if (trimmed.includes('*/')) {
                inMultiLineComment = false;
                const afterComment = trimmed.split('*/')[1]?.trim() || '';
                if (afterComment && !afterComment.startsWith('//')) {
                    linesOfCode++;
                }
            }
            continue;
        }
        
        if (trimmed.includes('/*')) {
            inMultiLineComment = true;
            const beforeComment = trimmed.split('/*')[0].trim();
            if (beforeComment) {
                linesOfCode++;
            }
            if (trimmed.includes('*/')) {
                inMultiLineComment = false;
                const parts = trimmed.split('*/');
                if (parts.length > 1) {
                    const afterComment = parts[1].trim();
                    if (afterComment && !afterComment.startsWith('//')) {
                        linesOfCode++;
                    }
                }
            }
            continue;
        }
        
        if (trimmed.startsWith('//')) {
            continue;
        }
        
        linesOfCode++;
    }
    
    const classRegex = /\bclass\s+(\w+)/g;
    const classMatches = Array.from(text.matchAll(classRegex));
    const classes = classMatches.length;
    
    let cleanText = text;
    cleanText = cleanText.replace(/"[^"]*"/g, '""');
    cleanText = cleanText.replace(/'[^']*'/g, "''");
    cleanText = cleanText.replace(/\/\/.*$/gm, '');
    cleanText = cleanText.replace(/\/\*[\s\S]*?\*\//g, '');
    
    const functions: FunctionInfo[] = [];
    const seenPositions = new Set<number>();
    
    const pattern1 = /([\w\s*&:<>]+\s+)(\w+)\s*\([^)]*\)\s*\{/g;
    let match;
    while ((match = pattern1.exec(cleanText)) !== null) {
        const funcName = match[2];
        const matchIndex = match.index!;
        
        if (seenPositions.has(matchIndex)) {
            continue;
        }
        
        const keywords = ['if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'delete'];
        if (keywords.includes(funcName)) {
            continue;
        }
        
        const beforeMatch = cleanText.substring(Math.max(0, matchIndex - 50), matchIndex);
        if (beforeMatch.match(/\b(if|for|while|switch|catch|return|new|delete)\s*$/)) {
            continue;
        }
        
        seenPositions.add(matchIndex);
        const funcInfo = extractFunctionInfo(cleanText, text, matchIndex, funcName);
        if (funcInfo) {
            functions.push(funcInfo);
        }
    }
    
    const pattern2 = /(\w+)::(\w+)\s*\([^)]*\)\s*\{/g;
    while ((match = pattern2.exec(cleanText)) !== null) {
        const funcName = `${match[1]}::${match[2]}`;
        const matchIndex = match.index!;
        
        if (seenPositions.has(matchIndex)) {
            continue;
        }
        
        seenPositions.add(matchIndex);
        const funcInfo = extractFunctionInfo(cleanText, text, matchIndex, funcName);
        if (funcInfo) {
            functions.push(funcInfo);
        }
    }
    
    const pattern3 = /([~]?)(\w+)\s*\([^)]*\)\s*\{/g;
    while ((match = pattern3.exec(cleanText)) !== null) {
        const funcName = (match[1] ? '~' : '') + match[2];
        const matchIndex = match.index!;
        
        if (seenPositions.has(matchIndex)) {
            continue;
        }
        
        const keywords = ['if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'delete'];
        if (keywords.includes(match[2])) {
            continue;
        }
        
        const beforeMatch = cleanText.substring(Math.max(0, matchIndex - 50), matchIndex);
        if (beforeMatch.match(/\b(if|for|while|switch|catch|return|new|delete)\s*$/)) {
            continue;
        }
        
        seenPositions.add(matchIndex);
        const funcInfo = extractFunctionInfo(cleanText, text, matchIndex, funcName);
        if (funcInfo) {
            functions.push(funcInfo);
        }
    }
    
    const totalComplexity = functions.reduce((sum, f) => sum + f.complexity, 0);
    
    const complexityByFunction = functions
        .map(f => ({ name: f.name, complexity: f.complexity }))
        .sort((a, b) => b.complexity - a.complexity);
    
    return {
        linesOfCode,
        functions: functions.length,
        classes,
        complexityByFunction,
        totalComplexity
    };
}

function extractFunctionInfo(cleanText: string, originalText: string, matchIndex: number, funcName: string): FunctionInfo | null {
    const lineNumber = originalText.substring(0, matchIndex).split('\n').length;
    let braceCount = 0;
    let foundFirstBrace = false;
    let endIndex = matchIndex;
    
    for (let i = matchIndex; i < cleanText.length; i++) {
        const char = cleanText[i];
        if (char === '{') {
            braceCount++;
            foundFirstBrace = true;
        } else if (char === '}') {
            braceCount--;
            if (foundFirstBrace && braceCount === 0) {
                endIndex = i + 1;
                break;
            }
        }
    }
    
    if (!foundFirstBrace) {
        return null;
    }
    
    const functionBody = cleanText.substring(matchIndex, endIndex);
    const complexity = calculateComplexity(functionBody);
    
    const endLine = originalText.substring(0, endIndex).split('\n').length;
    
    return {
        name: funcName,
        startLine: lineNumber,
        endLine: endLine,
        complexity: complexity
    };
}

function calculateComplexity(code: string): number {
    let complexity = 1;
    
    complexity += (code.match(/\bif\s*\(/g) || []).length;
    complexity += (code.match(/\bfor\s*\(/g) || []).length;
    complexity += (code.match(/\bwhile\s*\(/g) || []).length;
    complexity += (code.match(/\bswitch\s*\(/g) || []).length;
    complexity += (code.match(/\bcatch\s*\(/g) || []).length;
    complexity += (code.match(/&&/g) || []).length;
    complexity += (code.match(/\|\|/g) || []).length;
    complexity += (code.match(/\bcase\s+/g) || []).length;
    
    return complexity;
}

export function activate(context: vscode.ExtensionContext) {
    const disposable = vscode.commands.registerCommand(
        'cpp-code-metrics.showMetrics',
        () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor) {
                vscode.window.showErrorMessage('Нет активного редактора');
                return;
            }

            const document = editor.document;
            const fileName = document.fileName.toLowerCase();
            
            const cppExtensions = ['.cpp', '.h', '.hpp', '.cc', '.cxx', '.hxx'];
            const isCppFile = cppExtensions.some(ext => fileName.endsWith(ext));
            
            if (!isCppFile) {
                vscode.window.showWarningMessage('Это не C++ файл');
                return;
            }

            const text = document.getText();
            const metrics = analyzeCppFile(text);

            let complexityDetails = '';
            if (metrics.complexityByFunction.length > 0) {
                const topFunctions = metrics.complexityByFunction.slice(0, 1);
                complexityDetails = ` | Топ функции: ${topFunctions.map(f => `${f.name}(${f.complexity})`).join(', ')}`;
            }

            const mainMessage = 
                `📊 C++ Метрики: Строк: ${metrics.linesOfCode} | Функций: ${metrics.functions} | Классов: ${metrics.classes} | Сложность: ${metrics.totalComplexity}`;

            const detailedMessage = mainMessage + complexityDetails;
            
            vscode.window.showInformationMessage(detailedMessage);
        }
    );

    context.subscriptions.push(disposable);
}

export function deactivate() {}
