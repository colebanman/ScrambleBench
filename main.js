const JavascriptObfuscator = require('./JavascriptObfuscator/index.js');

const code = `
function complexCalculation(n) {
    let result = 0;
    for (let i = 0; i < n; i++) {
        if (i % 2 === 0) {
            result += (i * 2);
        } else {
            result -= i;
        }
    }
    return result;
}

const config = {
    iterations: 25,
    prefix: "Result: "
};

const value = complexCalculation(config.iterations);
console.log(config.prefix + value);
`;

const obfuscator = new JavascriptObfuscator(code);
const obfuscatedCode = obfuscator.obfuscate();

console.log(obfuscatedCode);
