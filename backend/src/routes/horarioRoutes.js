const router = require('express').Router();
const { exigirPermissao } = require('../middlewares/exigirPermissao');
const { listar, criarOficina, editarRegular } = require('../controllers/horarioController');

router.use(exigirPermissao('administracao:acessar'));
router.get('/horarios', listar);
router.post('/horarios/oficinas', criarOficina);
router.patch('/horarios/regulares/:turno', editarRegular);

module.exports = router;
