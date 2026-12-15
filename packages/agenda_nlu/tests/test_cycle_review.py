from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import os
import unittest

from agenda_nlu.selective_cli import write_cycle_round, write_round


class CycleReviewTest(unittest.TestCase):
    def setUp(self):
        self.temp=TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.home=Path(self.temp.name)
        self.payload={'rows':[{'blind':False,'reasons':['critical']}]}
        self.rendered='<html>formulario ficticio</html>'
        self.patches=[patch('agenda_nlu.selective_cli.review_payload',side_effect=lambda *a,**k:self.payload),
                      patch('agenda_nlu.selective_cli.owner_key',return_value=b'fake-key'),
                      patch('agenda_nlu.selective_cli.private_form',side_effect=lambda *a:self.rendered)]
        for item in self.patches:
            item.start(); self.addCleanup(item.stop)

    def cycle(self):
        return write_cycle_round(self.home,self.home,set(),scores=self.home/'scores',curation={})

    def test_reuse_uses_exact_html_digest_and_detects_changes(self):
        first=self.cycle()
        name='Revision-selectiva-'+sha256(self.rendered.encode('utf8')).hexdigest()+'.html'
        self.assertEqual(first['private_form'],name)
        path=self.home/name
        self.assertEqual(path.read_bytes(),self.rendered.encode())
        self.assertEqual(self.cycle(),first)
        self.rendered='<html>formulario modificado</html>'
        self.assertNotEqual(self.cycle()['private_form'],name)
        self.rendered='<html>formulario ficticio</html>'
        path.write_bytes(b'alterado')
        with self.assertRaises(ValueError): self.cycle()
        self.assertEqual(path.read_bytes(),b'alterado')

    def test_empty_or_conflicting_existing_file_never_reused(self):
        name='Revision-selectiva-'+sha256(self.rendered.encode()).hexdigest()+'.html'
        target=self.home/name
        target.write_bytes(b'')
        with self.assertRaises(ValueError): self.cycle()
        self.assertEqual(target.read_bytes(),b'')
        self.payload={'rows':[]}
        self.assertEqual(self.cycle(),{'remaining':0})
        self.assertEqual(target.read_bytes(),b'')

    def test_explicit_cli_path_remains_exclusive(self):
        output=self.home/'explicit.html'
        self.assertEqual(write_round(self.home,output,set(),scores=self.home/'scores',curation={})['active'],1)
        with self.assertRaises(ValueError): write_round(self.home,output,set(),scores=self.home/'scores',curation={})
        self.assertEqual(output.read_bytes(),self.rendered.encode())

    def test_rejects_hardlinks_and_git_directories(self):
        result=self.cycle(); target=self.home/result['private_form']
        try: os.link(target,self.home/'other.html')
        except OSError: self.skipTest('Hardlinks unavailable')
        with self.assertRaises(ValueError): self.cycle()
        (self.home/'other.html').unlink()
        (self.home/'.git').mkdir()
        with self.assertRaises(ValueError): self.cycle()

    def test_rejects_symlink_if_supported(self):
        name='Revision-selectiva-'+sha256(self.rendered.encode()).hexdigest()+'.html'
        actual=self.home/'other'; actual.write_bytes(self.rendered.encode())
        try: (self.home/name).symlink_to(actual)
        except OSError: self.skipTest('Symlinks unavailable')
        with self.assertRaises(ValueError): self.cycle()

if __name__ == '__main__': unittest.main()
