import base64
import io
import os
import unittest
import zipfile
from unittest.mock import patch

from openpyxl import load_workbook
from pptx import Presentation

with patch.dict(os.environ, {"CONNECTOR_TOKEN": "unit-test"}):
    import server


class ChartTest(unittest.TestCase):
    def generate(self, fmt, content, chart="column"):
        result = server.execute({"operation": fmt, "config": {"title": "区域", "chart": chart}, "text": content})
        return io.BytesIO(base64.b64decode(result["file"]["data"]))

    def test_editable_charts(self):
        content = '区域,金额\n"华东,一区",105.25\n华西,-9.40'
        sheet = load_workbook(self.generate("xlsx", content)).active
        self.assertEqual(list(sheet.values), [("区域", "金额"), ("华东,一区", 105.25), ("华西", -9.4)])
        self.assertEqual(len(sheet._charts), 1)
        package = self.generate("pptx", content)
        with zipfile.ZipFile(package) as deck:
            self.assertFalse(any("/embeddings/" in name for name in deck.namelist()))
        slide = Presentation(package).slides[0]
        graph = next(shape.chart for shape in slide.shapes if shape.has_chart)
        self.assertEqual(graph.series[0].values, (105.25, -9.4))
        self.assertEqual([cat.label for cat in graph.plots[0].categories], ["华东,一区", "华西"])

    def test_reject_invalid_or_unsafe_chart_input(self):
        for text in ("a,b", "a,b\nx,y,z", "a,b\nx,NaN", "a,b\n=1+1,2", "a,b\nx,=3",
                     "a,b\nx,1234567890123456", "a,b\n" + "x,5\n" * 41):
            with self.subTest(text=text), self.assertRaises(ValueError):
                self.generate("pptx", text)

    def test_plain_content_stays_literal(self):
        sheet = load_workbook(self.generate("xlsx", "=1+1\n华西,50", "")).active
        self.assertEqual(sheet["A1"].data_type, "s")
        self.assertEqual(sheet["A2"].value, "华西,50")
        self.assertFalse(sheet._charts)
