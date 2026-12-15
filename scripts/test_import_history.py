import importlib.util, tempfile, csv, unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location('importer','scripts/import_history_to_worker.py')
mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
class ImporterTests(unittest.TestCase):
    def test_symbol_mapping(self):
        self.assertEqual(mod.SYMBOL_MAP['XAUUSD'],'XAU/USD')
        self.assertEqual(mod.SYMBOL_MAP['BTCUSDT'],'BTC/USD')
    def test_csv_grouped_by_utc_month_and_ms(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'x.csv'
            with p.open('w',newline='') as f:
                w=csv.writer(f); w.writerow(['timestamp','open','high','low','close'])
                w.writerow([1735689600,1,2,.5,1.5])
            months=mod.read_months(p)
            self.assertIn('2025-01',months)
            self.assertEqual(months['2025-01'][0]['t'],1735689600000)
if __name__=='__main__': unittest.main()
