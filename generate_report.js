import fs from 'fs';
import path from 'path';

const resultsPath = './results/results.json';
const benchmarksPath = './benchmarks/benchmarks.json';

if (!fs.existsSync(resultsPath)) {
    console.error('Results file not found!');
    process.exit(1);
}

const resultsData = JSON.parse(fs.readFileSync(resultsPath, 'utf8'));
const benchmarksData = JSON.parse(fs.readFileSync(benchmarksPath, 'utf8'));

const categories = {
    "Language Syntax & Scoping": [1, 14, 19],
    "Object-Oriented Programming": [5, 6, 8, 11, 12, 18],
    "Collection API": [3, 4, 7, 10, 13, 17],
    "Dynamic & System API": [2, 9, 15, 16, 20]
};

// Map benchmark ID to category name
const idToCategory = {};
for (const [category, ids] of Object.entries(categories)) {
    ids.forEach(id => idToCategory[id] = category);
}

const models = new Set();
const categoryStats = {}; // { category: { model: { correct: 0, total: 0 } } }

Object.entries(resultsData.benchmarks).forEach(([id, benchmark]) => {
    const category = idToCategory[id] || "Uncategorized";
    if (!categoryStats[category]) categoryStats[category] = {};

    Object.entries(benchmark.models).forEach(([modelName, data]) => {
        models.add(modelName);
        if (!categoryStats[category][modelName]) {
            categoryStats[category][modelName] = { correct: 0, total: 0, time: 0, cost: 0, tokens: 0 };
        }
        categoryStats[category][modelName].total++;
        if (data.correct) categoryStats[category][modelName].correct++;
        categoryStats[category][modelName].time += data.timeSeconds || 0;
        categoryStats[category][modelName].cost += data.cost || 0;
        categoryStats[category][modelName].tokens += (data.tokens?.input || 0) + (data.tokens?.output || 0);
    });
});

const modelList = Array.from(models);
const categoryList = Object.keys(categories);

const reportHtml = `
<!DOCTYPE html>
<html lang="en" class="dark">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>ScrambleBench Results</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
    <script>
        tailwind.config = {
            darkMode: 'class',
            theme: {
                extend: {
                    colors: {
                        dark: '#0f172a',
                        card: '#1e293b'
                    }
                }
            }
        }
    </script>
    <style>
        body { background-color: #0f172a; color: #f8fafc; }
    </style>
</head>
<body class="p-8">
    <div class="max-w-7xl mx-auto">
        <header class="mb-12 text-center">
            <h1 class="text-5xl font-extrabold mb-4 bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-emerald-400">
                ScrambleBench Analysis
            </h1>
            <p class="text-slate-400 text-xl">Deobfuscation Benchmark Results - ${new Date(resultsData.lastUpdated).toLocaleDateString()}</p>
        </header>

        <!-- Summary Cards -->
        <div class="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
            ${modelList.map(model => {
                const totalCorrect = Object.values(categoryStats).reduce((sum, cat) => sum + (cat[model]?.correct || 0), 0);
                const totalTests = Object.values(categoryStats).reduce((sum, cat) => sum + (cat[model]?.total || 0), 0);
                const accuracy = (totalCorrect / totalTests * 100).toFixed(1);
                return `
                <div class="bg-card p-6 rounded-2xl shadow-xl border border-slate-700">
                    <h3 class="text-slate-400 text-sm font-semibold uppercase tracking-wider mb-2">${model}</h3>
                    <div class="text-4xl font-bold text-white mb-2">${accuracy}%</div>
                    <div class="w-full bg-slate-700 rounded-full h-2.5">
                        <div class="bg-blue-500 h-2.5 rounded-full" style="width: ${accuracy}%"></div>
                    </div>
                    <p class="text-slate-500 text-sm mt-4">${totalCorrect} / ${totalTests} correct</p>
                </div>
                `;
            }).join('')}
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-12">
            <!-- Category Accuracy Chart -->
            <div class="bg-card p-8 rounded-2xl shadow-xl border border-slate-700">
                <h2 class="text-2xl font-bold mb-6">Category-wise Accuracy</h2>
                <canvas id="categoryChart"></canvas>
            </div>

            <!-- Cost vs Performance -->
            <div class="bg-card p-8 rounded-2xl shadow-xl border border-slate-700">
                <h2 class="text-2xl font-bold mb-6">Inference Efficiency</h2>
                <canvas id="efficiencyChart"></canvas>
            </div>
        </div>

        <!-- Detailed Table -->
        <div class="bg-card rounded-2xl shadow-xl border border-slate-700 overflow-hidden">
            <div class="p-8 border-b border-slate-700">
                <h2 class="text-2xl font-bold text-white">Benchmark Breakdown</h2>
            </div>
            <div class="overflow-x-auto">
                <table class="w-full text-left border-collapse">
                    <thead>
                        <tr class="bg-slate-800/50">
                            <th class="p-4 font-semibold text-slate-300">Category</th>
                            ${modelList.map(m => `<th class="p-4 font-semibold text-slate-300 text-center">${m}</th>`).join('')}
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-700">
                        ${categoryList.map(cat => `
                            <tr>
                                <td class="p-4 font-medium">${cat}</td>
                                ${modelList.map(m => {
                                    const stats = categoryStats[cat]?.[m];
                                    const acc = stats ? (stats.correct / stats.total * 100).toFixed(0) : 0;
                                    const colorClass = acc > 75 ? 'text-emerald-400' : acc > 40 ? 'text-amber-400' : 'text-rose-400';
                                    return `<td class="p-4 text-center ${colorClass} font-bold">${acc}% <span class="text-slate-500 text-xs font-normal">(${stats?.correct || 0}/${stats?.total || 0})</span></td>`;
                                }).join('')}
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    </div>

    <script>
        const ctxCategory = document.getElementById('categoryChart').getContext('2d');
        new Chart(ctxCategory, {
            type: 'radar',
            data: {
                labels: ${JSON.stringify(categoryList)},
                datasets: ${JSON.stringify(modelList.map((model, i) => ({
                    label: model,
                    data: categoryList.map(cat => {
                        const stats = categoryStats[cat]?.[model];
                        return stats ? (stats.correct / stats.total * 100) : 0;
                    }),
                    borderColor: ['#60a5fa', '#34d399', '#f472b6', '#fbbf24'][i % 4],
                    backgroundColor: ['#60a5fa33', '#34d39933', '#f472b633', '#fbbf2433'][i % 4],
                })))}
            },
            options: {
                scales: {
                    r: {
                        beginAtZero: true,
                        max: 100,
                        backgroundColor: '#1e293b',
                        grid: { color: '#334155' },
                        angleLines: { color: '#334155' },
                        pointLabels: { color: '#94a3b8', font: { size: 12 } },
                        ticks: { display: false }
                    }
                },
                plugins: {
                    legend: { labels: { color: '#f8fafc' } }
                }
            }
        });

        const ctxEfficiency = document.getElementById('efficiencyChart').getContext('2d');
        new Chart(ctxEfficiency, {
            type: 'bar',
            data: {
                labels: ${JSON.stringify(modelList)},
                datasets: [{
                    label: 'Correct Answers per 1M Tokens',
                    data: ${JSON.stringify(modelList.map(model => {
                        const totalCorrect = Object.values(categoryStats).reduce((sum, cat) => sum + (cat[model]?.correct || 0), 0);
                        const totalTokens = Object.values(categoryStats).reduce((sum, cat) => sum + (cat[model]?.tokens || 0), 0);
                        return totalTokens > 0 ? (totalCorrect / totalTokens * 1000000).toFixed(2) : 0;
                    }))},
                    backgroundColor: '#60a5fa',
                    borderRadius: 8
                }]
            },
            options: {
                scales: {
                    y: { 
                        beginAtZero: true, 
                        grid: { color: '#334155' }, 
                        ticks: { color: '#94a3b8' },
                        title: { display: true, text: 'Answers / 1M Tokens', color: '#94a3b8' }
                    },
                    x: { ticks: { color: '#94a3b8' } }
                },
                plugins: {
                    legend: { display: false }
                }
            }
        });
    </script>
</body>
</html>
`;

fs.writeFileSync('report.html', reportHtml);
console.log('Report generated at report.html');
