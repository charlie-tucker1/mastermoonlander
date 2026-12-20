// Short passages for the text-editing drill: Python, C++ and plain notes, written for this
// trainer (not taken from any repository). Rules the drill relies on: 3 to 6 lines, every line
// under 64 characters, ASCII only, no tabs, no trailing spaces, no blank lines.

const py = (text) => ({ lang: 'python', text });
const cpp = (text) => ({ lang: 'c++', text });
const note = (text) => ({ lang: 'note', text });

export const PASSAGES = [
  py(`def mean(values):
    total = sum(values)
    return total / len(values)`),
  py(`import numpy as np
returns = np.diff(np.log(prices))
vol = returns.std() * np.sqrt(252)
print(f"annual vol {vol:.3f}")`),
  py(`df = pd.read_csv("trades.csv", parse_dates=["time"])
df = df.sort_values("time")
df["notional"] = df["price"] * df["size"]
daily = df.groupby(df["time"].dt.date)["notional"].sum()`),
  py(`for epoch in range(epochs):
    optimizer.zero_grad()
    loss = criterion(model(x), y)
    loss.backward()
    optimizer.step()`),
  py(`def clip(x, low, high):
    if x < low:
        return low
    if x > high:
        return high
    return x`),
  py(`weights = np.ones(n) / n
signal = returns @ weights
sharpe = signal.mean() / signal.std()
print(round(sharpe, 2))`),
  py(`class Counter:
    def __init__(self):
        self.count = 0
    def bump(self, step=1):
        self.count += step`),
  py(`with open(path) as handle:
    rows = [line.split(",") for line in handle]
header, body = rows[0], rows[1:]
print(len(body), "rows")`),
  py(`x = torch.randn(batch, features)
w = torch.zeros(features, requires_grad=True)
pred = x @ w
loss = ((pred - target) ** 2).mean()`),
  py(`def rolling_max(xs, window):
    out = []
    for i in range(len(xs)):
        start = max(0, i - window + 1)
        out.append(max(xs[start:i + 1]))
    return out`),
  py(`merged = left.merge(right, on="ticker", how="inner")
merged = merged.dropna(subset=["close"])
merged["gap"] = merged["open"] - merged["close"].shift()`),
  py(`seen = set()
unique = []
for item in items:
    if item not in seen:
        seen.add(item)
        unique.append(item)`),
  py(`try:
    value = float(text)
except ValueError:
    value = None
finally:
    count += 1`),
  py(`grid = np.linspace(0.0, 1.0, num=101)
density = np.exp(-grid ** 2 / 2)
area = np.trapz(density, grid)
print(area)`),
  py(`def fib(n):
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a`),
  py(`stats = {"mean": xs.mean(), "max": xs.max()}
for name, value in stats.items():
    print(name.ljust(6), round(value, 4))`),
  cpp(`int main() {
    std::vector<int> v{3, 1, 2};
    std::sort(v.begin(), v.end());
    return v.front();
}`),
  cpp(`template <typename T>
T clamp(T x, T lo, T hi) {
    return x < lo ? lo : (x > hi ? hi : x);
}`),
  cpp(`__global__ void add(const float* a, float* b, int n) {
    int i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i < n) b[i] += a[i];
}`),
  cpp(`struct Order {
    double price;
    int size;
    bool is_buy;
};`),
  cpp(`for (int i = 0; i < rows; ++i) {
    for (int j = 0; j < cols; ++j) {
        out[i * cols + j] = in[j * rows + i];
    }
}`),
  cpp(`auto start = std::chrono::steady_clock::now();
run_kernel(data, size);
auto stop = std::chrono::steady_clock::now();
auto ms = (stop - start).count() / 1e6;`),
  cpp(`class Tensor {
public:
    explicit Tensor(size_t n) : data_(n) {}
    float& operator[](size_t i) { return data_[i]; }
    std::vector<float> data_;
};`),
  cpp(`std::unordered_map<std::string, int> counts;
for (const auto& word : words) {
    ++counts[word];
}`),
  cpp(`if (status != cudaSuccess) {
    std::cerr << cudaGetErrorString(status) << '\\n';
    return 1;
}`),
  cpp(`double dot(const double* x, const double* y, int n) {
    double acc = 0.0;
    for (int k = 0; k < n; ++k) acc += x[k] * y[k];
    return acc;
}`),
  cpp(`std::string line;
while (std::getline(file, line)) {
    if (line.empty()) continue;
    lines.push_back(line);
}`),
  cpp(`void swap_rows(Matrix& m, int a, int b) {
    for (int c = 0; c < m.cols; ++c)
        std::swap(m(a, c), m(b, c));
}`),
  cpp(`const int threads = 256;
const int blocks = (n + threads - 1) / threads;
scale<<<blocks, threads>>>(d_x, alpha, n);
cudaDeviceSynchronize();`),
  cpp(`bool is_power_of_two(unsigned x) {
    return x != 0 && (x & (x - 1)) == 0;
}`),
  note(`Packing list for the hike
Two litres of water and a paper map.
A rain jacket, even if the sky is clear.
Snacks for the top and a torch for the way down.`),
  note(`Bread, first attempt
Mix 500 g of flour with 350 g of water.
Add 10 g of salt and a little yeast.
Leave the dough overnight, then bake for 40 minutes.`),
  note(`Garden plan for spring
Tomatoes go along the south wall.
Beans climb the fence; peas go in early.
Water in the evening, not at noon.`),
  note(`Bug report
Steps: open the page, then resize the window.
Expected: the table keeps its columns.
Actual: the last column drops below the rest.`),
  note(`Release notes
Fixed a crash when the input file is empty.
The export now writes dates in ISO format.
Removed the old --fast option; it did nothing.`),
  note(`Keyboard notes
Hold the thumb key first, then tap the letter.
Keep the wrists level and the shoulders loose.
Stop when anything hurts; speed can wait.`),
  note(`Recipe: tomato soup
Soften an onion in butter for ten minutes.
Add two tins of tomatoes and a cup of stock.
Simmer for twenty minutes, then blend until smooth.`),
  note(`Book club, next month
We read the first four chapters by the 9th.
Bring one question and one favourite line.
Tea is at four; the talk starts at half past.`),
  note(`Telescope log
Clear sky, no moon, light wind from the west.
Saturn's rings were sharp at 120x.
Clouds came in after midnight; packed up at one.`),
  note(`Bike service checklist
Pump the tyres to the pressure on the sidewall.
Oil the chain, then wipe off what is left over.
Check both brakes before the first hill.`),
  note(`House rules for the shared kitchen
Wash what you use before you leave.
Label anything you put in the fridge.
The last one out turns off the lights.`),
  note(`Choir rehearsal
Warm up at seven; we start with the second piece.
Altos, watch the entry at bar 32.
Bring a pencil and last week's sheets.`),
  note(`Moving day
Boxes for the kitchen go in the van first.
Keep the kettle, two mugs and the tools in the car.
Meter readings: take a photo of each before leaving.`),
  py(`parser = argparse.ArgumentParser()
parser.add_argument("--days", type=int, default=30)
args = parser.parse_args()
print(args.days)`),
];
