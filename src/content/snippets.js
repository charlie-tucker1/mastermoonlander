// Practice lines for the typing-in-context drill (drills/text.js). Written for this trainer; not
// taken from any repository or other trainer. Rules every line keeps (checked in tests/text.test.js):
// 25 to 70 characters, ASCII, no tabs, no leading or trailing space (indentation is never typed).
//
// Code lines are idiomatic but standalone: they are typing material, not a program, so names
// such as df, rng, model or d_a are assumed to exist.

const lines = (block) => block.split('\n').map((s) => s.trim()).filter(Boolean);

// Python: pandas, NumPy, PyTorch and plain Python, weighted toward analysis code.
export const PYTHON = lines(String.raw`
from collections import defaultdict, Counter
from dataclasses import dataclass, field
from typing import Callable, Iterable, Optional
import torch.nn.functional as F
df = pd.read_csv("prices.csv", parse_dates=["date"])
df = df.set_index("date").sort_index()
rets = df["close"].pct_change().dropna()
vol = rets.rolling(21).std() * np.sqrt(252)
df["mid"] = (df["bid"] + df["ask"]) / 2
df["spread_bps"] = 1e4 * (df["ask"] - df["bid"]) / df["mid"]
wide = df.pivot(index="date", columns="ticker", values="ret")
out = df.groupby("sector")["ret"].agg(["mean", "std"])
df.loc[df["volume"] == 0, "volume"] = np.nan
mask = (df["ret"].abs() > 0.1) & df["liquid"]
df = df[~mask].copy(deep=True)
df.columns = [c.lower().strip() for c in df.columns]
merged = trades.merge(quotes, on=["sym", "ts"], how="left")
merged = pd.merge_asof(trades, quotes, on="ts", by="sym")
monthly = rets.resample("ME").apply(lambda r: (1 + r).prod() - 1)
z = (x - x.mean()) / x.std(ddof=1)
df["rank"] = df.groupby("date")["score"].rank(pct=True)
top = df.nlargest(10, "mcap")[["ticker", "mcap"]]
print(df.describe().T.round(3))
counts = df["side"].value_counts(normalize=True)
df = df.query("price > 0 and size >= 100")
df["hour"] = df.index.hour.astype("int8")
cum = (1 + rets).cumprod()
dd = cum / cum.cummax() - 1
print(f"max drawdown: {dd.min():.2%}")
sharpe = rets.mean() / rets.std() * np.sqrt(252)
print(f"Sharpe {sharpe:.2f} over {len(rets)} days")
df.to_parquet("clean/prices.parquet", index=False)
lagged = df.groupby("ticker")["ret"].shift(1)
corr = wide.corr(method="spearman")
na_share = df.isna().mean().sort_values(ascending=False)
df = df.dropna(subset=["close", "volume"])
df["sig"] = np.where(df["z"] > 1, -1, 0)
last_row = df.iloc[-1, :].to_dict()
sub = df.loc["2024-01-01":"2024-06-30", ["close"]]
x = np.arange(10, dtype=np.float64)
rng = np.random.default_rng(seed=42)
A = rng.standard_normal((n, k)) * sigma
beta, *_ = np.linalg.lstsq(X, y, rcond=None)
resid = y - X @ beta; sse = resid @ resid
cov = np.cov(R, rowvar=False)
w = np.linalg.solve(cov, np.ones(len(cov)))
w /= w.sum(); w = np.round(w, 4)
r2 = 1 - resid.var() / y.var()
idx = np.argsort(scores)[::-1][:20]
eye = np.eye(4) + 0.1 * np.ones((4, 4))
X = np.column_stack([np.ones(n), x1, x2])
y_hat = X @ np.linalg.pinv(X) @ y
mask = np.isfinite(a) & (a > 0)
a[a < 0] = 0.0; a[np.isnan(a)] = 0.0
b = a.reshape(-1, 4).mean(axis=1)
c = np.clip(z, -3.0, 3.0)
d = np.diff(np.log(prices))
e = np.cumsum(d, axis=0)[-1]
print(np.allclose(A @ np.linalg.inv(A), np.eye(n)))
u, s, vt = np.linalg.svd(X, full_matrices=False)
evr = s**2 / np.sum(s**2)
q = np.quantile(x, [0.05, 0.5, 0.95])
hist, edges = np.histogram(x, bins=50)
t = np.linspace(0.0, 1.0, num=101)
assert x.shape == (n, k), x.shape
mask = np.triu(np.ones((n, n), dtype=bool), k=1)
x = torch.randn(32, 128, device="cuda")
model = nn.Sequential(nn.Linear(128, 64), nn.ReLU())
logits = model(x).squeeze(-1)
loss = F.cross_entropy(logits, y)
opt = torch.optim.AdamW(model.parameters(), lr=3e-4)
opt.zero_grad(set_to_none=True)
torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
with torch.no_grad(), torch.autocast("cuda"):
preds = logits.argmax(dim=-1)
acc = (preds == y).float().mean().item()
print(f"epoch {epoch}: loss={loss.item():.4f}")
for xb, yb in DataLoader(ds, batch_size=64, shuffle=True):
xb, yb = xb.to(device), yb.to(device)
h = torch.relu(x @ W1 + b1)
attn = torch.softmax(q @ k.transpose(-2, -1) / d**0.5, dim=-1)
torch.save(model.state_dict(), "ckpt/model.pt")
model.load_state_dict(torch.load("ckpt/model.pt"))
x = x.view(x.size(0), -1)
emb = nn.Embedding(vocab_size, d_model, padding_idx=0)
self.proj = nn.Linear(d_model, 3 * d_model, bias=False)
def __init__(self, d_in: int, d_out: int) -> None:
return self.norm(x + self.drop(self.attn(x)))
device = "cuda" if torch.cuda.is_available() else "cpu"
x = torch.tensor([[1.0, 2.0], [3.0, 4.0]])
y = x.T @ x + torch.eye(2) * 1e-3
w = torch.zeros(k, requires_grad=True)
grad, = torch.autograd.grad(loss, [w])
mask = torch.arange(T)[None, :] < lengths[:, None]
scores = scores.masked_fill(~mask, float("-inf"))
out = torch.cat([a, b], dim=1).unsqueeze(0)
assert x.dim() == 3 and x.shape[-1] == C
k = k.view(B, T, n_head, C // n_head).transpose(1, 2)
sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=100)
g = torch.Generator().manual_seed(1234)
x = F.dropout(x, p=0.1, training=self.training)
def forward(self, x: torch.Tensor) -> torch.Tensor:
class Head(torch.nn.Module):
def mean(xs: list[float]) -> float:
return sum(xs) / len(xs) if xs else 0.0
squares = [x * x for x in range(10) if x % 2 == 0]
lookup = {k: v for k, v in zip(keys, values)}
pairs = sorted(pairs, key=lambda p: (p[1], -p[0]))
total += price * qty if side == "B" else 0
remaining -= filled if filled <= remaining else 0
weights[name] *= decay ** (now - last_seen[name])
steps = (n + batch - 1) // batch
@dataclass(frozen=True, slots=True)
class Position(NamedTuple):
@functools.lru_cache(maxsize=None)
@pytest.mark.parametrize("n", [1, 2, 10])
def __repr__(self) -> str:
return f"Order({self.side!r}, {self.qty})"
if not isinstance(x, (int, float)):
raise ValueError(f"bad value: {x!r}")
except (KeyError, IndexError) as err:
with open(path, "r", encoding="utf-8") as fh:
rows = [line.rstrip("\n").split(",") for line in fh]
config = {"lr": 1e-3, "epochs": 20, "seed": 7}
warmup = config.get("warmup_steps", 0)
for i, (a, b) in enumerate(zip(xs, ys)):
while lo < hi and xs[mid] != target:
mid = (lo + hi) // 2 if hi > lo else lo
if a is None or b is None:
names = ", ".join(sorted(set(tickers)))
key = f"{ticker}_{date:%Y%m%d}"
parts = s.split(":", maxsplit=1)
nums = list(map(int, line.split()))
best = max(scores, key=scores.get)
seen: set[str] = set(); order: list[str] = []
cache: dict[str, float] = {}
def run(fn: Callable[[int], int], n: int) -> int:
result = fn(*args, **kwargs)
def wrapper(*args, **kwargs):
return {**base, "name": name, "tags": [*tags, "new"]}
first, *rest = sorted(values)
prev, cur = cur, prev + cur
ok = 0 <= idx < len(arr) and arr[idx] is not None
flag = bool(x) and not (y or z)
close = abs(a - b) <= 1e-9 * max(abs(a), abs(b))
path = Path(root) / "data" / f"{name}.csv"
logger.info("loaded %d rows from %s", len(df), path)
yield from (x for x in it if x is not None)
s = s.replace("\t", " ").strip()
text = "\n".join(lines) + "\n"
pattern = re.compile(r"^(\w+)=(\d+)$")
if (m := pattern.match(line)) is not None:
items.sort(key=lambda kv: kv[1], reverse=True)
evens, odds = nums[::2], nums[1::2]
grid = [[0] * cols for _ in range(rows)]
grid[r][c] = max(grid[r - 1][c], grid[r][c - 1]) + 1
score = 2 * prec * rec / (prec + rec + 1e-12)
assert abs(total - 1.0) < 1e-6, f"sum is {total}"
print("ok" if all(v >= 0 for v in values) else "negative")
counts = Counter(word.lower() for word in words)
by_day: defaultdict[str, list] = defaultdict(list)
by_day[ts.date()].append(px)
df.plot(x="date", y=["close", "vwap"], figsize=(10, 4))
fig, ax = plt.subplots(1, 2, figsize=(12, 4))
ax[0].set_title(f"{ticker}: daily returns")
plt.savefig("out/rets.png", dpi=150, bbox_inches="tight")
vwap = (df["px"] * df["qty"]).sum() / df["qty"].sum()
df["ret_5d"] = df["close"].pct_change(5).shift(-5)
df = df.reset_index().rename(columns={"index": "ts"})
ic = df.groupby("date").apply(lambda g: g["sig"].corr(g["fwd"]))
print(ic.mean(), ic.std(), ic.mean() / ic.std())
df["bucket"] = pd.qcut(df["score"], q=5, labels=False)
df.loc[:, "w"] = df["w"] / df["w"].abs().sum()
ts = pd.Timestamp("2025-03-14 09:30", tz="America/New_York")
df = df.between_time("09:30", "16:00")
df.index = pd.to_datetime(df.index, utc=True)
s = pd.Series([1.5, None, 3.0], index=["a", "b", "c"])
s = s.fillna(s.median()).astype(float)
df[["lo", "hi"]] = df["range"].str.split("-", expand=True)
df["sym"] = df["sym"].str.upper().str.strip()
dups = df[df.duplicated(["sym", "ts"], keep=False)]
pnl = (pos.shift(1) * rets).sum(axis=1)
turnover = pos.diff().abs().sum(axis=1).mean()
raise SystemExit(main(sys.argv[1:]))
parser.add_argument("--lr", type=float, default=3e-4)
args = parser.parse_args()
nums = [int(x) for x in input().split()]
print(*sorted(nums), sep=" ")
lo, hi = min(prices), max(prices)
assert sorted(out) == list(range(n))
return round(100 * hits / max(total, 1), 1)
res = {t: df[df.sym == t].ret.std() for t in tickers}
print(f"{name:<10}{value:>8.3f}")
print("{:>6} | {:<12}".format(i, name))
line = "%s,%d,%.4f" % (sym, qty, px)
data = json.loads(raw)["results"][0]
json.dump(data, fh, indent=2, sort_keys=True)
env = os.environ.get("DATA_DIR", "/tmp/data")
subprocess.run(["nvidia-smi"], check=True)
elapsed = time.perf_counter() - t0
is_pow2 = n > 0 and (n & (n - 1)) == 0
mode = os.O_CREAT | os.O_WRONLY | os.O_TRUNC
h = (h * 31 + ord(ch)) % 1_000_000_007
high, low = value >> 8, value & 0xFF
y = x ** 0.5 if x >= 0 else float("nan")
def fetch(sym: str, *, start: str | None = None) -> pd.DataFrame:
`);

// C++, including CUDA kernels and launches.
export const CPP = lines(String.raw`
#include <cuda_runtime.h>
#include <condition_variable>
using Matrix = std::vector<std::vector<double>>;
template <typename T, std::size_t N>
std::vector<int> v{1, 2, 3, 4, 5};
std::sort(v.begin(), v.end(), std::greater<>{});
auto it = std::find(v.begin(), v.end(), target);
if (it != v.end()) return *it;
std::unordered_map<std::string, int> counts;
for (const auto& w : words) ++counts[w];
for (std::size_t i = 0; i < n; ++i) {
for (int j = i + 1; j < n && a[j] < a[i]; ++j)
const double mean = sum / static_cast<double>(n);
auto sq = [](double x) { return x * x; };
std::transform(a.begin(), a.end(), b.begin(), sq);
auto total = std::accumulate(v.begin(), v.end(), 0.0);
int* buf = new int[n](); delete[] buf;
auto book = std::make_unique<Book>(depth);
std::shared_ptr<Engine> eng = std::make_shared<Engine>();
void swap(int& a, int& b) { int t = a; a = b; b = t; }
const std::string& name() const { return name_; }
explicit Order(double px, int qty) : px_(px), qty_(qty) {}
virtual ~Strategy() = default;
virtual double score(const Bar& bar) const = 0;
double score(const Bar& bar) const override;
std::cout << "px=" << px << " qty=" << qty << '\n';
std::printf("%d rows, %.3f ms\n", n, ms);
if (argc < 2) { std::cerr << "usage\n"; return 1; }
return a.size() == b.size() && a[0] == b[0];
std::array<float, 4> w = {0.1f, 0.2f, 0.3f, 0.4f};
static_assert(sizeof(float) == 4, "need 32-bit floats");
constexpr int kBlock = 256;
int grid = (n + kBlock - 1) / kBlock;
add<<<grid, kBlock>>>(d_a, d_b, d_c, n);
__global__ void add(const float* a, const float* b, float* c)
int i = blockIdx.x * blockDim.x + threadIdx.x;
if (i < n) c[i] = a[i] + b[i];
__shared__ float tile[32][33];
tile[threadIdx.y][threadIdx.x] = A[row * n + col];
for (int k = 0; k < 32; ++k) acc += a[k] * b[k];
cudaMalloc(&d_x, n * sizeof(float));
cudaMemcpy(d_x, h_x, bytes, cudaMemcpyHostToDevice);
CUDA_CHECK(cudaDeviceSynchronize());
cudaFree(d_x); cudaFree(d_y);
float v = __ldg(&x[blockIdx.x]);
atomicAdd(&hist[bin], 1u);
v += __shfl_down_sync(0xffffffff, v, offset);
for (int s = blockDim.x / 2; s > 0; s >>= 1)
dim3 block(16, 16), grid((w + 15) / 16, (h + 15) / 16);
cudaStream_t stream; cudaStreamCreate(&stream);
kernel<<<grid, block, smem, stream>>>(args...);
template <int TILE> __global__ void gemm(float* C) {
std::lock_guard<std::mutex> lock(mu_);
std::thread worker([&] { run(queue); });
for (auto& t : threads) t.join();
std::optional<int> find(const std::string& key) const;
if (auto v = cache.find(k); v != cache.end()) {
return found ? std::optional{x} : std::nullopt;
std::string s = std::to_string(x) + "%";
auto [lo, hi] = std::minmax_element(v.begin(), v.end());
std::pair<int, double> best{-1, 0.0};
enum class Side : std::uint8_t { Buy, Sell };
struct Bar { double open, high, low, close; };
switch (side) { case Side::Buy: return 1; default: return -1; }
std::vector<double> out(n, 0.0);
out.reserve(n); out.push_back(x);
v.erase(std::remove(v.begin(), v.end(), 0), v.end());
std::string_view sv = line.substr(0, pos);
auto pos = line.find(',');
int x = std::stoi(std::string(sv));
while (std::getline(in, line)) rows.push_back(parse(line));
std::ifstream in("data.csv");
if (!in) throw std::runtime_error("cannot open file");
try { run(); } catch (const std::exception& e) { log(e); }
using namespace std::chrono_literals;
auto t0 = std::chrono::steady_clock::now();
std::this_thread::sleep_for(10ms);
x = (x << 1) | (y >> 31);
bool set = (flags & (1u << bit)) != 0;
return a.px < b.px || (a.px == b.px && a.id < b.id);
Node* next = cur->next; cur->next = prev;
if (node == nullptr || node->left == nullptr) return;
this->size_ += other.size_;
const auto& [key, value] = *map.begin();
std::cout << std::fixed << std::setprecision(4);
double* row = &m[i * cols];
const float* __restrict__ x, float* __restrict__ y
std::vector<std::thread> threads; threads.reserve(k);
std::move(v.begin(), v.end(), std::back_inserter(w));
Book(Book&& other) noexcept = default;
Book& operator=(const Book&) = delete;
bool operator<(const Order& o) const { return px < o.px; }
friend std::ostream& operator<<(std::ostream& os, const Bar& b);
std::priority_queue<int, std::vector<int>, std::greater<>> pq;
pq.push(x); if (pq.size() > k) pq.pop();
auto cmp = [](const auto& a, const auto& b) { return a < b; };
std::span<const float> xs(data, n);
namespace quant { double vwap(std::span<const Fill> f); }
#if defined(__CUDACC__) && __CUDA_ARCH__ >= 800
int lane = threadIdx.x % 32, warp = threadIdx.x / 32;
float4 v = reinterpret_cast<const float4*>(x)[i];
y[i] = alpha * x[i] + y[i];
size_t bytes = static_cast<size_t>(n) * sizeof(float);
printf("max err %e at %d\n", err, idx);
assert(std::abs(got - want) < 1e-5f);
cudaMemcpy(h_c.data(), d_c, bytes, cudaMemcpyDeviceToHost);
cudaEventRecord(start); add<<<g, b>>>(x, n);
cudaEventElapsedTime(&ms, start, stop);
int main(int argc, char** argv) {
std::uniform_real_distribution<double> u(0.0, 1.0);
std::mt19937_64 gen{std::random_device{}()};
double r = std::log(px / prev);
if (std::isnan(x) || std::isinf(x)) return 0.0;
template <class F> auto timed(F&& f) { return f(); }
auto res = std::invoke(std::forward<F>(f), args...);
#define CUDA_CHECK(x) check((x), __FILE__, __LINE__)
`);

// Prose: plain statements about astronomy, geography, cooking, music, sport and computing,
// chosen to carry capitals (all 26), commas, apostrophes, quotes, questions and numbers.
export const PROSE = lines(String.raw`
The Moon takes about 27 days to circle the Earth.
Jupiter has more than 90 known moons; Saturn has more.
Venus is hotter than Mercury, although it is farther out.
"Is that a planet or a star?" is a fair question at dusk.
Mars looks red because its soil is full of iron oxide.
Light from the Sun reaches Earth in about 8 minutes.
Neptune was predicted by calculation, then found in 1846.
Uranus spins on its side, so its seasons last 21 years.
Halley's comet returns roughly every 76 years.
The Milky Way holds at least 100 billion stars.
In the north, Orion is a winter sight: look for the belt.
Polaris sits almost exactly above the North Pole.
Water boils at 100 degrees Celsius at sea level.
Zinc and copper together make brass, not bronze.
Quartz is harder than glass but softer than topaz.
Kelvin's scale starts at absolute zero: minus 273.15 C.
Xenon is a noble gas; it glows blue in a lamp.
Yeast turns sugar into gas, which makes bread rise.
Bread needs flour, water, salt and time; that's all.
Don't open the oven door in the first 20 minutes.
A pinch of salt makes sweet things taste sweeter.
For plain rice, use 2 cups of water for each cup of rice.
"Low and slow" is the rule for a good tomato sauce.
Fresh basil goes in at the end, never at the start.
Olive oil is pressed from the fruit, not from the seed.
Garlic burns fast: add it after the onions, not before.
Green tea turns bitter if the water is boiling.
Coffee beans are seeds; the fruit around them is red.
Honey keeps for years because it holds so little water.
The Nile flows north, which surprises many people.
Lake Baikal is the deepest lake on Earth (1,642 m).
Iceland sits on a ridge where two plates pull apart.
Everest still grows, by about 4 mm a year.
The Amazon carries more water than any other river.
Deserts can be cold: Antarctica is the driest continent.
Quito lies almost on the equator, 2,850 m above the sea.
Zambia and Zimbabwe share the Victoria Falls.
Kyoto was Japan's capital for more than 1,000 years.
Oslo, Helsinki and Reykjavik all lie north of 59 degrees.
Wellington is the southernmost capital in the world.
Yellowstone became the first national park in 1872.
Vancouver gets far more rain than most of Canada.
Xi'an was the eastern end of the old Silk Road.
Jakarta, Java's largest city, is slowly sinking.
Ulaanbaatar is the coldest capital city on Earth.
A marathon is 42.195 km; a half is 21.0975 km.
In chess, the queen moves any distance in a straight line.
"Check" is a warning; "checkmate" ends the game.
A tennis set is usually won at 6 games, with a margin of 2.
Football is 11 a side; rugby union is 15 a side.
The Tour de France lasts 3 weeks and has 21 stages.
In golf the lowest score wins, which makes it unusual.
A piano has 88 keys: 52 white and 36 black.
Bach wrote 6 suites for the cello; all are still played.
A violin has 4 strings, tuned G, D, A and E.
"Forte" means loud; "piano" means soft.
An octave doubles the frequency of a note.
Jazz grew up in New Orleans around 1900.
Mozart wrote his first symphony at the age of 8.
Drums keep time; the bass tells you where the chord is.
Honeybees dance to tell the hive where the flowers are.
An octopus has 3 hearts and blue blood.
Owls can't move their eyes, so they turn their heads.
Whales are mammals: they breathe air and nurse their young.
A giraffe's neck has 7 bones, the same as yours.
Hummingbirds can fly backwards; few other birds can.
Oak trees may live for 500 years or more.
Bamboo is a grass, and some kinds grow 90 cm a day.
Salmon return to the river where they hatched.
Elephants mourn their dead, or seem to.
The first computer mouse was made of wood, in 1964.
"Hello, world" has opened programming books since 1978.
A byte is 8 bits; a kilobyte is 1,024 bytes (or 1,000).
Unix time counts seconds from January 1, 1970.
The word "bug" was in use before computers existed.
QWERTY dates from the 1870s and was made for typewriters.
Email is older than the web by about 20 years.
Why is the sky blue? Short waves of light scatter most.
What's heavier: a kilo of feathers or a kilo of lead?
If it rains tonight, we'll move the table inside.
It's not the heat, it's the humidity.
Leave early, take the coast road, and stop for lunch.
"Measure twice, cut once," the carpenter said.
The library opens at 9 and closes at 5, except Sundays.
Turn left at the bridge; the bakery is on the right.
Is the museum open on Monday? No: Tuesday to Sunday.
February has 28 days, or 29 in a leap year.
Autumn begins in September north of the equator.
Good maps show scale, north and the date they were drawn.
Zero was written as a number in India by the year 628.
Icebergs float because ice is lighter than water.
Glass is made mostly of sand, melted at 1,700 degrees.
`);

// Fragments for symbol runs: short pieces of code built around the symbol pairs and tokens that
// research/05 measured as frequent (np. pd. df[ [:, ): ", () ")  std:: :: ); -> == && ...).
// Slots are filled with short names when a run is built:
//   $a $b $c  identifiers    $f function   $m NumPy function   $k $j  string keys    $n number    $T type    $h header
//   $$ is a literal dollar sign.
export const FRAGMENTS = {
  py: [
    '$a[:, 0]', 'df["$k"]', 'df[["$k", "$j"]]', 'np.$m($a[:, $n])', 'pd.concat([$a, $b])',
    'self.$a = $b', 'if $a == $b:', '$a != $b', '($a, $b)', '[$a, $b]', '{"$k": $a}',
    'f"{$a:.2f}"', 'def $f($a) -> int:', '$a ** 2', '$a += 1', 'lambda $a: $a * 2', '$a[::-1]',
    'df.loc[df["$k"] > 0]', 'print($a, end="")', '"$k": [$a],', '$a or $b', '# $a', '$a % $n',
    '$a @ $b', '@property', '$a[-1]', '$a.$f()', '$f($a)):', 'if not $a:', '$a[$n:]',
    '$a, $b = $b, $a', '$a[$n] = $b', "df['$k']", "'$k',", '$a // $n', '$a_$b', '__init__',
    '__name__', 'np.$m($a)', 'pd.Series($a)', '"\\n".join($a)', '`$a`', '$a | None', '$a & $b',
    '~$a', '$a ^ $b', '$a < $b <= $n', '*args, **kwargs', 'f"$${$a:,.0f}"', '"%.2f" % $a',
    '$a.$b($c),', '($a)).', '$f($a, $b))', '[$a]]', '"$k"),', '$f("$k")', '$a[$b][$c]',
    '{**$a, "$k": $b}', '$a: list[int] = []', '$a -= $b', '$a *= $n', '$a /= $n', '$a >= 0',
    'x = $a if $b else $c', '"$k?"', '$a != 0 and not $b', 'self.$a[$n]', 'df.$f(axis=1)',
  ],
  cpp: [
    'std::vector<int> $a{};', 'std::sort($a.begin(), $a.end());', '$a->$b()', 'for (int i = 0; i < $n; ++i)',
    'auto& $a = $b[i];', '#include <$h>', 'const T& $a', '$f<<<$a, $b>>>($c);', '__global__ void $f(float* $a)',
    'if (!$a) return;', '$a && $b', '$a || $b', "std::cout << $a << '\\n';", 'template <typename T>',
    '$a = nullptr;', '[&](int $a) { return $a; }', '~$T()', '$a ^= $b;', '$a |= 1u;', '#define N $n',
    '$a % 32', 'int* $a = &$b;', '$a ? $b : 0', 'std::size_t $a', '$T::$f()', '"$k"', '$a == $b', '$a != nullptr',
    '{$a, $b}', '$a[$n] = $b;', '#pragma once', 'std::string("$$") + $a', '$f($a));', '$f();', '$f($a),',
    '"$k");', 'static_cast<int>($a)', 'std::make_unique<$T>()', '$a += $b;', '$a <<= 1;', '$a >> $n', '&$a[0]',
    '++$a;', '--$a;', '$a / $b', '// $a', '$a.$f();', 'return {$a, $b};', 'auto [$a, $b] = $c;',
    '$a->$b->$c', '#endif', '"$k", $a);', 'std::move($a)', '$f({$a, $b});',
  ],
};

// Words for the slots: short, and typed often in this kind of code.
export const SLOTS = {
  a: ['x', 'y', 'v', 'w', 'px', 'qty', 'ret', 'idx', 'acc', 'buf', 'lo', 'hi', 'mid', 'row', 'col', 'n', 'out', 'z'],
  f: ['sum', 'mean', 'std', 'max', 'min', 'sort', 'size', 'abs', 'norm', 'fit', 'load', 'step', 'run'],
  // NumPy functions only (used where a fragment is written np.$m): every one of these exists.
  m: ['sum', 'mean', 'std', 'max', 'min', 'sort', 'abs', 'diff', 'log', 'sqrt', 'exp', 'cumsum'],
  k: ['px', 'ret', 'bid', 'ask', 'qty', 'ts', 'sym', 'vol', 'date', 'side'],
  n: ['0', '1', '2', '4', '8', '16', '32', '10', '100', '256'],
  T: ['Book', 'Order', 'Bar', 'Node', 'Buf', 'Fill'],
  h: ['vector', 'string', 'cmath', 'memory', 'array', 'span'],
};
