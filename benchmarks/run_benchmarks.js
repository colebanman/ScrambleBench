const fs = require('fs');
const path = require('path');
const JavascriptObfuscator = require('../JavascriptObfuscator/index.js');

const benchmarksPath = path.join(__dirname, 'benchmarks.json');
const benchmarksData = JSON.parse(fs.readFileSync(benchmarksPath, 'utf8'));
const benchmarks = benchmarksData.tests || [];

console.log(`Starting Benchmark Test Suit (${benchmarks.length} tests)...\n`);

let passed = 0;
let failed = 0;

for (const b of benchmarks) {
    process.stdout.write(`[${b.id}/${benchmarks.length}] Testing: ${b.name}... `);
    
    try {
        const obfuscator = new JavascriptObfuscator(b.code);
        const obfuscatedCode = obfuscator.obfuscate();
        
        let actualOutput = '';
        const originalLog = console.log;
        console.log = (msg) => { actualOutput += msg; };
        
        eval(obfuscatedCode);
        
        console.log = originalLog;
        actualOutput = actualOutput.trim();

        if (actualOutput === b.expected) {
            console.log('PASSED');
            passed++;
        } else {
            console.log('FAILED');
            console.log(`   - Expected: "${b.expected}"`);
            console.log(`   - Actual:   "${actualOutput}"`);
            failed++;
        }
    } catch (e) {
        console.log('CRASHED');
        console.log(`   - Error: ${e.message}`);
        failed++;
    }
}

console.log(`\nResults: ${passed} passed, ${failed} failed.`);
if (failed === 0) {
    console.log('SUCCESS: All obfuscation benchmarks passed!');
} else {
    console.log('FAILURE: Some benchmarks did not produce expected output.');
    process.exit(1);
}
